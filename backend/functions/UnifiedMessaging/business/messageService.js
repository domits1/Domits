import MessageRepository from "../data/messageRepository.js";
import ThreadRepository from "../data/threadRepository.js";
import BookingRepository from "../data/bookingRepository.js";
import InboxChannelPreferenceRepository from "../data/inboxChannelPreferenceRepository.js";
import { findHiddenPlatforms, isThreadHidden } from "./inboxPlatforms.js";
import GuestMessageNotifier from "./guestMessageNotifier.js";
import HostMessageNotifier from "./hostMessageNotifier.js";
import { findOrCreateBookingThread } from "./bookingThread.js";
import IntegrationAccountRepository from "../.shared/integrations/repositories/integrationAccountRepository.js";
import { createDefaultProviderAdapters, resolveProviderAdapter } from "./providerAdapterRegistry.js";
import publishRealtimeMessage from "./publishRealtimeMessage.js";
import { badRequest, conflict, forbidden, notFound } from "../util/httpErrors.js";
import { signMessage, signMessages } from "../util/attachmentUrlSigner.js";
import { parseStoredAttachments } from "../util/storedAttachments.js";
import { isWhatsAppGuestLinkOn } from "./whatsappGuestLink.js";

const isExternalProviderPayload = (payload) => Boolean(payload.platform) && payload.platform !== "DOMITS";
const resolveParticipantId = (explicitId, fallbackId) => explicitId || fallbackId;

const buildExternalThreadPayload = (payload, senderId, recipientId) => ({
  integrationAccountId: payload.integrationAccountId,
  platform: payload.platform,
  externalThreadId: payload.externalThreadId,
  hostId: resolveParticipantId(payload.hostId || null, senderId),
  guestId: resolveParticipantId(payload.guestId || null, recipientId),
  propertyId: payload.propertyId ?? null,
  status: "OPEN",
});

const buildThreadPayload = (payload, senderId, recipientId) => ({
  hostId: resolveParticipantId(payload.hostId || null, senderId),
  guestId: resolveParticipantId(payload.guestId || null, recipientId),
  propertyId: payload.propertyId ?? null,
  bookingId: payload.bookingId ?? null,
  platform: payload.platform || "DOMITS",
  externalThreadId: payload.externalThreadId,
  integrationAccountId: payload.integrationAccountId ?? null,
});

const idsEqual = (left, right) => String(left || "") === String(right || "");

const TASK_COMPLETION_MESSAGE_TYPE = "request_completed";
const TASK_COMPLETION_ID_PREFIX = "property-task-completed:";

const getThreadBookingId = (thread) => thread?.bookingId || thread?.bookingid || null;

const validateBookingMatchesThread = (booking, thread, authenticatedUserId) => {
  if (!booking) return false;
  if (!idsEqual(booking.guestid, authenticatedUserId)) return false;
  if (!idsEqual(booking.hostid, thread?.hostId)) return false;
  if (thread?.propertyId && !idsEqual(booking.property_id, thread.propertyId)) return false;
  return true;
};

const normalizeThread = (thread) => {
  if (!thread) return null;
  return {
    ...thread,
    bookingId: getThreadBookingId(thread),
  };
};

const PROVIDER_ERROR_MESSAGES = {
  CHANNEX_INTEGRATION_NOT_FOUND: "This Channex connection could not be found.",
  CHANNEX_RECONNECT_REQUIRED: "This Channex connection needs to be reconnected.",
  CHANNEX_THREAD_ID_REQUIRED: "This conversation is missing its Channex thread reference.",
  CHANNEX_ATTACHMENTS_UNSUPPORTED: "Channex does not support sending attachments yet.",
  UNAUTHORIZED: "This channel connection is no longer authorized.",
  MESSAGING_NOT_INSTALLED: "Messaging is not enabled for this channel connection.",
  THREAD_NOT_FOUND: "This conversation could not be found on the channel.",
  OTA_MESSAGING_UNSUPPORTED: "This channel does not support sending messages.",
};
const DEFAULT_PROVIDER_ERROR_MESSAGE = "This message could not be delivered.";
const resolveProviderErrorMessage = (code) => PROVIDER_ERROR_MESSAGES[code] || DEFAULT_PROVIDER_ERROR_MESSAGE;

const PROVIDER_RESULT_SAFE_FIELDS = ["accepted", "mode", "channel", "recipientId", "recipientWhatsAppId", "messageType"];

const buildAllowListedProviderFailureResult = (rawProviderResult, errorMessage) => {
  const allowed = {};
  for (const field of PROVIDER_RESULT_SAFE_FIELDS) {
    if (rawProviderResult && Object.hasOwn(rawProviderResult, field)) {
      allowed[field] = rawProviderResult[field];
    }
  }
  allowed.error = errorMessage;
  return allowed;
};

const buildGenericProviderFailureResult = (recipientId, platform) => ({
  accepted: false,
  channel: platform,
  recipientId,
});

const parseStoredMetadata = (metadata) => {
  if (typeof metadata !== "string") return metadata;
  try {
    return JSON.parse(metadata);
  } catch {
    return metadata;
  }
};

const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

const readWhatsAppTarget = (metadata) => {
  if (metadata?.channel !== "WHATSAPP" || !metadata.whatsappNumber || !metadata.integrationAccountId) return null;
  return { whatsappNumber: metadata.whatsappNumber, integrationAccountId: metadata.integrationAccountId };
};

const cameInFromWhatsApp = (message) =>
  message?.direction === "INBOUND" &&
  message.externalSenderType === "GUEST" &&
  readWhatsAppTarget(parseStoredMetadata(message.metadata)) !== null;

const isReplyWindowClosed = (message, now) =>
  now - Number(message.externalCreatedAt ?? message.createdAt) > WHATSAPP_REPLY_WINDOW_MS;

const readWhatsAppReplyTarget = (message, now) => {
  if (!cameInFromWhatsApp(message) || isReplyWindowClosed(message, now)) return null;
  return readWhatsAppTarget(parseStoredMetadata(message.metadata));
};

const toWhatsAppReplyPayload = (payload, target) => ({
  ...payload,
  platform: "WHATSAPP",
  content: payload.content ?? payload.text ?? "",
  integrationAccountId: target.integrationAccountId,
  externalThreadId: target.whatsappNumber,
  metadata: {
    ...(typeof payload.metadata === "string" ? { rawMetadata: payload.metadata } : payload.metadata),
    channel: "WHATSAPP",
    whatsappNumber: target.whatsappNumber,
    integrationAccountId: target.integrationAccountId,
  },
});

const buildStoredMetadata = (payload, providerResult) => {
  if (!isExternalProviderPayload(payload)) {
    return payload.metadata;
  }

  const baseMetadata =
    typeof payload.metadata === "string" ? { rawMetadata: payload.metadata } : payload.metadata || {};

  return JSON.stringify({
    ...baseMetadata,
    providerResult,
  });
};

const channexBookingDetails = (details) => ({
  ...(details?.guestName ? { guestName: details.guestName } : {}),
  ...(details?.bookingSource ? { bookingSource: details.bookingSource } : {}),
});

class MessageService {
  constructor({
    realtimePublisher = publishRealtimeMessage,
    providerAdapters = createDefaultProviderAdapters(),
    integrationAccounts = new IntegrationAccountRepository(),
    attachmentSigner = { signMessage, signMessages },
    inboxChannelPreferences = new InboxChannelPreferenceRepository(),
    guestMessageNotifier = new GuestMessageNotifier(),
    hostMessageNotifier = new HostMessageNotifier(),
  } = {}) {
    this.messageRepository = new MessageRepository();
    this.threadRepository = new ThreadRepository();
    this.bookingRepository = new BookingRepository();
    this.providerAdapters = providerAdapters;
    this.realtimePublisher = realtimePublisher;
    this.integrationAccounts = integrationAccounts;
    this.attachmentSigner = attachmentSigner;
    this.inboxChannelPreferences = inboxChannelPreferences;
    this.guestMessageNotifier = guestMessageNotifier;
    this.hostMessageNotifier = hostMessageNotifier;
  }

  async resolveDomitsBookingThread(payload, senderId, recipientId) {
    return findOrCreateBookingThread(this.threadRepository, buildThreadPayload(payload, senderId, recipientId));
  }

  async resolveThread(payload, senderId, recipientId) {
    let threadId = payload.threadId || null;
    let thread = null;
    const shouldUpsertExternalThread =
      isExternalProviderPayload(payload) && payload.integrationAccountId && payload.externalThreadId;

    if (!threadId) {
      if (shouldUpsertExternalThread) {
        thread = await this.threadRepository.upsertExternalThread(buildExternalThreadPayload(payload, senderId, recipientId));
      } else {
        thread = payload.bookingId
          ? await this.resolveDomitsBookingThread(payload, senderId, recipientId)
          : await this.threadRepository.findThread(senderId, recipientId, payload.propertyId);
        if (!thread) {
          thread = await this.threadRepository.createThread(buildThreadPayload(payload, senderId, recipientId));
        }
      }

      return { thread, threadId: thread.id };
    }

    if (shouldUpsertExternalThread) {
      thread = await this.threadRepository.upsertExternalThread(buildExternalThreadPayload(payload, senderId, recipientId));
      threadId = thread.id;
    }

    return { thread, threadId };
  }

  async loadBookingOr404(bookingId) {
    const booking = await this.bookingRepository.getBookingById(bookingId);
    if (!booking) throw notFound("Booking not found.");
    return booking;
  }

  async getMatchingLegacyBookings(thread, authenticatedUserId) {
    if (!thread?.hostId) return [];
    if (!thread?.propertyId) {
      return await this.bookingRepository.findBookingsForGuestHost({
        guestId: authenticatedUserId,
        hostId: thread.hostId,
      });
    }
    return await this.bookingRepository.findBookingsForGuestHostProperty({
      guestId: authenticatedUserId,
      hostId: thread.hostId,
      propertyId: thread.propertyId,
    });
  }

  async assertGuestThreadReservationAccess(thread, authenticatedUserId) {
    const bookingId = getThreadBookingId(thread);

    if (bookingId) {
      const booking = await this.loadBookingOr404(bookingId);
      if (!validateBookingMatchesThread(booking, thread, authenticatedUserId)) {
        throw forbidden("This conversation is not connected to one of your reservations.");
      }
      return booking;
    }

    if (thread?.propertyId && thread?.platform === "DOMITS") {
      return null;
    }

    const matches = await this.getMatchingLegacyBookings(thread, authenticatedUserId);
    if (matches.length === 0) {
      throw forbidden("This conversation is not connected to one of your reservations.");
    }

    if (matches.length > 1) {
      throw forbidden("This legacy conversation matches multiple reservations.");
    }

    return matches[0];
  }

  async assertThreadAccess(thread, authenticatedUser) {
    if (!thread) throw notFound("Thread not found.");

    const userId = authenticatedUser.userId;
    if (idsEqual(thread.hostId, userId)) {
      return { role: "host", thread: normalizeThread(thread), booking: null };
    }

    if (idsEqual(thread.guestId, userId)) {
      const booking = await this.assertGuestThreadReservationAccess(thread, userId);
      return { role: "guest", thread: normalizeThread(thread), booking };
    }

    throw forbidden("You are not a participant in this conversation.");
  }

  assertNoSpoofedSender(payload, authenticatedUserId) {
    if (payload.senderId && !idsEqual(payload.senderId, authenticatedUserId)) {
      throw forbidden("senderId does not match the authenticated user.");
    }
  }

  assertConsistentOptionalId(value, expected, label) {
    if (value !== undefined && value !== null && !idsEqual(value, expected)) {
      throw forbidden(`${label} does not match the authorized conversation context.`);
    }
  }

  validateMessagePayload(payload) {
    const content = String(payload?.content || payload?.text || "");
    const attachments = Array.isArray(payload?.attachments) ? payload.attachments : null;
    if (!content.trim() && (!attachments || attachments.length === 0)) {
      throw badRequest("Message content or attachment is required.");
    }
  }

  assertSupportedProvider(payload) {
    if (!isExternalProviderPayload(payload)) return;
    resolveProviderAdapter(this.providerAdapters, payload.platform);
  }

  async assertNewExternalConversationOwnership(payload, senderId) {
    const integration = await this.integrationAccounts.getById(payload.integrationAccountId);
    if (!integration || !idsEqual(integration.userId, senderId)) {
      throw forbidden("You do not own this integration account.");
    }
  }

  async assertWhatsAppConnected(integrationAccountId, userId) {
    const integration = await this.integrationAccounts.getById(integrationAccountId);
    if (!integration || !idsEqual(integration.userId, userId)) {
      throw forbidden("You do not own this integration account.");
    }
    if (integration.status !== "CONNECTED") {
      throw conflict("WhatsApp is not connected. Connect it again to retry this message.");
    }
  }

  async assertReplyWindowOpen(threadId, userId) {
    const latest = await this.messageRepository.getLatestIncomingMessage(threadId, userId);
    if (cameInFromWhatsApp(latest) && isReplyWindowClosed(latest, Date.now())) {
      throw conflict(
        "The guest's last WhatsApp message is more than 24 hours old. Send a new message to reply on Domits."
      );
    }
  }

  async findWhatsAppReplyTarget(payload, threadId, senderId) {
    if (!isWhatsAppGuestLinkOn()) return null;
    if (!threadId || payload.platform !== "DOMITS" || !idsEqual(payload.hostId, senderId)) return null;
    const latest = await this.messageRepository.getLatestIncomingMessage(threadId, senderId);
    return readWhatsAppReplyTarget(latest, Date.now());
  }

  async resolveDelivery(payload, threadId, senderId, recipientId) {
    const onDomits = { payload, providerRecipientId: recipientId };
    const target = await this.findWhatsAppReplyTarget(payload, threadId, senderId);
    if (!target) return onDomits;

    const integration = await this.integrationAccounts.getById(target.integrationAccountId);
    if (integration?.status !== "CONNECTED") return onDomits;
    if (!idsEqual(integration.userId, senderId)) throw forbidden("You do not own this integration account.");

    return { payload: toWhatsAppReplyPayload(payload, target), providerRecipientId: target.whatsappNumber };
  }

  async sendViaProviderAdapter(payload, recipientId) {
    const adapter = resolveProviderAdapter(this.providerAdapters, payload.platform);

    try {
      const providerResult = await adapter.sendMessage({
        integrationAccountId: payload.integrationAccountId,
        recipientId,
        content: payload.content,
        attachments: payload.attachments,
        externalThreadId: payload.externalThreadId,
      });

      return {
        providerResult,
        platformMessageId: providerResult?.providerMessageId || null,
        deliveryStatus: "sent",
        errorCode: null,
        errorMessage: null,
      };
    } catch (error) {
      const errorCode = error?.code || `${payload.platform}_SEND_FAILED`;
      const errorMessage = resolveProviderErrorMessage(errorCode);
      const rawProviderResult =
        typeof adapter.describeFailure === "function"
          ? adapter.describeFailure(payload, recipientId, error)
          : buildGenericProviderFailureResult(recipientId, payload.platform);
      const providerResult = buildAllowListedProviderFailureResult(rawProviderResult, errorMessage);

      return {
        providerResult,
        platformMessageId: payload.platformMessageId ?? null,
        deliveryStatus: "failed",
        errorCode,
        errorMessage,
      };
    }
  }

  async resolveExistingThreadMessageContext(payload, authenticatedUser, senderId) {
    const threadId = payload.threadId;
    const thread = await this.threadRepository.getThreadById(threadId);
    const access = await this.assertThreadAccess(thread, authenticatedUser);
    const recipientId = idsEqual(access.thread.hostId, senderId) ? access.thread.guestId : access.thread.hostId;

    this.assertConsistentOptionalId(payload.recipientId, recipientId, "recipientId");
    this.assertConsistentOptionalId(payload.hostId, access.thread.hostId, "hostId");
    this.assertConsistentOptionalId(payload.guestId, access.thread.guestId, "guestId");
    this.assertConsistentOptionalId(payload.propertyId, access.thread.propertyId, "propertyId");
    this.assertConsistentOptionalId(payload.bookingId, getThreadBookingId(access.thread), "bookingId");

    return {
      senderId,
      recipientId,
      threadId,
      resolvedPayload: {
        ...payload,
        senderId,
        recipientId,
        hostId: access.thread.hostId,
        guestId: access.thread.guestId,
        propertyId: access.thread.propertyId ?? null,
        bookingId: getThreadBookingId(access.thread),
        platform: access.thread.platform || payload.platform || "DOMITS",
        integrationAccountId: access.thread.integrationAccountId ?? payload.integrationAccountId ?? null,
        externalThreadId: access.thread.externalThreadId ?? payload.externalThreadId ?? null,
      },
    };
  }

  async resolveBookingMessageContext(payload, senderId) {
    const booking = await this.loadBookingOr404(payload.bookingId);
    const isGuestStarter = idsEqual(booking.guestid, senderId);
    const isHostStarter = idsEqual(booking.hostid, senderId);

    if (!isGuestStarter && !isHostStarter) {
      throw forbidden("This booking does not belong to the authenticated user.");
    }

    const hostId = booking.hostid;
    const guestId = booking.guestid;
    const recipientId = isGuestStarter ? hostId : guestId;

    this.assertConsistentOptionalId(payload.recipientId, recipientId, "recipientId");
    this.assertConsistentOptionalId(payload.hostId, hostId, "hostId");
    this.assertConsistentOptionalId(payload.guestId, guestId, "guestId");
    this.assertConsistentOptionalId(payload.propertyId, booking.property_id, "propertyId");

    return {
      senderId,
      recipientId,
      threadId: null,
      resolvedPayload: {
        ...payload,
        senderId,
        recipientId,
        hostId,
        guestId,
        propertyId: booking.property_id,
        bookingId: booking.id,
        platform: payload.platform || "DOMITS",
      },
    };
  }

  async resolveHostMessageContext(payload, authenticatedUser, senderId) {
    const recipientId = payload.recipientId;

    if (!recipientId || idsEqual(recipientId, senderId)) {
      throw badRequest("recipientId is required.");
    }

    if (authenticatedUser.isHost) {
      this.assertConsistentOptionalId(payload.hostId, senderId, "hostId");
      if (!isExternalProviderPayload(payload)) {
        this.assertConsistentOptionalId(payload.guestId, recipientId, "guestId");
      }
      return {
        senderId,
        recipientId,
        threadId: null,
        resolvedPayload: {
          ...payload,
          senderId,
          recipientId,
          hostId: senderId,
          guestId: payload.guestId || recipientId,
          propertyId: payload.propertyId ?? null,
          bookingId: null,
          platform: payload.platform || "DOMITS",
        },
      };
    }

    if (!payload.propertyId) {
      throw badRequest("propertyId is required to start a conversation without a booking.");
    }
    if (!(await this.bookingRepository.hostOwnsProperty(recipientId, payload.propertyId))) {
      throw badRequest("propertyId does not belong to the specified host.");
    }
    this.assertConsistentOptionalId(payload.guestId, senderId, "guestId");
    this.assertConsistentOptionalId(payload.hostId, recipientId, "hostId");
    return {
      senderId,
      recipientId,
      threadId: null,
      resolvedPayload: {
        ...payload,
        senderId,
        recipientId,
        hostId: recipientId,
        guestId: senderId,
        propertyId: payload.propertyId,
        bookingId: null,
        platform: payload.platform || "DOMITS",
      },
    };
  }

  async resolveMessageContext(payload, authenticatedUser) {
    const senderId = authenticatedUser.userId;

    if (payload.threadId) {
      return await this.resolveExistingThreadMessageContext(payload, authenticatedUser, senderId);
    }

    if (payload.bookingId) {
      return await this.resolveBookingMessageContext(payload, senderId);
    }

    return await this.resolveHostMessageContext(payload, authenticatedUser, senderId);
  }

  async sendMessage(payload, authenticatedUser) {
    if (!payload || typeof payload !== "object") throw badRequest("Request body is required.");
    this.validateMessagePayload(payload);
    this.assertNoSpoofedSender(payload, authenticatedUser.userId);

    const { senderId, recipientId, threadId, resolvedPayload } = await this.resolveMessageContext(
      payload,
      authenticatedUser
    );

    this.assertSupportedProvider(resolvedPayload);

    if (!threadId && isExternalProviderPayload(resolvedPayload)) {
      await this.assertNewExternalConversationOwnership(resolvedPayload, senderId);
    }

    const { threadId: resolvedThreadId } = threadId
      ? { threadId }
      : await this.resolveThread(resolvedPayload, senderId, recipientId);

    const delivery = await this.resolveDelivery(resolvedPayload, resolvedThreadId, senderId, recipientId);
    const isExternalDelivery = isExternalProviderPayload(delivery.payload);

    let providerResult = null;
    let platformMessageId = resolvedPayload.platformMessageId ?? null;
    let deliveryStatus = isExternalDelivery ? "pending" : "delivered";
    let errorCode = null;
    let errorMessage = null;

    if (isExternalDelivery) {
      const sendResult = await this.sendViaProviderAdapter(delivery.payload, delivery.providerRecipientId);
      providerResult = sendResult.providerResult;
      platformMessageId = sendResult.platformMessageId;
      deliveryStatus = sendResult.deliveryStatus;
      errorCode = sendResult.errorCode;
      errorMessage = sendResult.errorMessage;
    }

    const messageContent = resolvedPayload.content ?? resolvedPayload.text ?? "";

    const message = await this.messageRepository.createMessage({
      threadId: resolvedThreadId,
      senderId,
      recipientId,
      content: messageContent,
      platformMessageId,
      metadata: buildStoredMetadata(delivery.payload, providerResult),
      attachments: resolvedPayload.attachments,
      deliveryStatus,
      direction: "OUTBOUND",
      externalCreatedAt: null,
      externalSenderType: isExternalDelivery ? "HOST" : null,
      complianceStatus: null,
      errorCode,
      errorMessage,
    });

    await this.threadRepository.updateThreadActivity({
      threadId: resolvedThreadId,
      direction: "OUTBOUND",
      eventAt: Date.now(),
    });

    if (idsEqual(resolvedPayload.hostId, recipientId)) {
      await this.guestMessageNotifier.notify({
        messageId: message.id,
        threadId: resolvedThreadId,
        hostId: recipientId,
        propertyId: resolvedPayload.propertyId ?? null,
        createdAt: message.createdAt,
      });
    } else if (!isExternalDelivery) {
      await this.hostMessageNotifier.notify({
        messageId: message.id,
        threadId: resolvedThreadId,
        recipientId,
        content: messageContent,
        attachments: resolvedPayload.attachments,
        createdAt: message.createdAt,
      });
    }

    return {
      statusCode: errorCode ? 502 : 201,
      response: await this.attachmentSigner.signMessage({
        ...message,
        threadId: resolvedThreadId,
        providerResult,
      }),
    };
  }

  async retryMessage(messageId, authenticatedUser) {
    const message = await this.messageRepository.getMessageById(messageId);
    if (!message) throw notFound("Message not found.");

    if (!idsEqual(message.senderId, authenticatedUser.userId)) {
      throw forbidden("Only the sender can retry this message.");
    }

    const thread = await this.threadRepository.getThreadById(message.threadId);
    await this.assertThreadAccess(thread, authenticatedUser);

    const threadPayload = {
      platform: thread.platform,
      integrationAccountId: thread.integrationAccountId,
      externalThreadId: thread.externalThreadId,
      content: message.content,
      attachments: parseStoredAttachments(message.attachments),
      metadata: parseStoredMetadata(message.metadata),
    };
    const whatsappTarget =
      thread.platform === "DOMITS" && isWhatsAppGuestLinkOn() ? readWhatsAppTarget(threadPayload.metadata) : null;
    const retryPayload = whatsappTarget ? toWhatsAppReplyPayload(threadPayload, whatsappTarget) : threadPayload;

    if (message.deliveryStatus !== "failed" || !isExternalProviderPayload(retryPayload)) {
      throw conflict("Only a failed message on a connected channel can be retried.");
    }
    this.assertSupportedProvider(retryPayload);
    if (whatsappTarget) {
      await this.assertWhatsAppConnected(whatsappTarget.integrationAccountId, authenticatedUser.userId);
      await this.assertReplyWindowOpen(message.threadId, authenticatedUser.userId);
    }

    const claimed = await this.messageRepository.claimFailedMessageForRetry(message.id);
    if (!claimed) throw conflict("This message is already being retried.");

    const sendResult = await this.sendViaProviderAdapter(
      retryPayload,
      whatsappTarget?.whatsappNumber ?? message.recipientId
    );

    const updated = await this.messageRepository.updateDeliveryResult(message.id, {
      deliveryStatus: sendResult.deliveryStatus,
      platformMessageId: sendResult.platformMessageId,
      errorCode: sendResult.errorCode,
      errorMessage: sendResult.errorMessage,
      metadata: buildStoredMetadata(retryPayload, sendResult.providerResult),
    });

    return {
      statusCode: sendResult.errorCode ? 502 : 200,
      response: await this.attachmentSigner.signMessage({
        ...updated,
        providerResult: sendResult.providerResult,
      }),
    };
  }

  async sendAutomatedDomitsMessage(payload) {
    if (!payload?.deliveryId || !payload?.automationId || !payload?.bookingId || !payload?.hostId) {
      throw badRequest("Validated automation context is incomplete.");
    }
    const content = String(payload.content || "");
    if (!content.trim()) throw badRequest("Automated message content is required.");

    const booking = await this.loadBookingOr404(payload.bookingId);
    if (!idsEqual(booking.hostid, payload.hostId)) {
      throw forbidden("Automation host does not own this booking.");
    }
    if (!idsEqual(booking.property_id, payload.propertyId)) {
      throw forbidden("Automation property does not match this booking.");
    }
    const existing = await this.messageRepository.findByAutomationDeliveryId(payload.deliveryId);
    if (existing) {
      const existingThread = await this.threadRepository.getThreadById(existing.threadId);
      if (
        !existingThread ||
        !idsEqual(existingThread.bookingId, booking.id) ||
        !idsEqual(existingThread.hostId, booking.hostid) ||
        !idsEqual(existingThread.guestId, booking.guestid) ||
        !idsEqual(existingThread.propertyId, booking.property_id)
      ) {
        throw forbidden("Existing automated message does not match this booking context.");
      }
      return {
        statusCode: 200,
        response: {
          ...existing,
          threadId: existing.threadId,
          reused: true,
          diagnostic: "Existing automated message reconciled.",
        },
      };
    }
    if (String(booking.status || "").trim().toLowerCase() !== "paid") {
      throw forbidden("Booking is not eligible for automated messaging.");
    }

    const resolvedPayload = {
      bookingId: booking.id,
      hostId: booking.hostid,
      guestId: booking.guestid,
      propertyId: booking.property_id,
      platform: "DOMITS",
      content,
      metadata: JSON.stringify({
        isAutomated: true,
        messageType: "booking_paid",
        automationId: payload.automationId,
        automationDeliveryId: payload.deliveryId,
      }),
    };
    const { threadId } = await this.resolveThread(resolvedPayload, booking.hostid, booking.guestid);
    const createdAt = Date.now();
    const stored = await this.messageRepository.createAutomatedMessageIfEligible({
      threadId,
      senderId: booking.hostid,
      recipientId: booking.guestid,
      content,
      automationDeliveryId: payload.deliveryId,
      automationId: payload.automationId,
      bookingId: booking.id,
      propertyId: booking.property_id,
      metadata: resolvedPayload.metadata,
      deliveryStatus: "delivered",
      direction: "OUTBOUND",
      createdAt,
    });
    if (!stored.message) {
      throw forbidden("Automation or booking became ineligible before message creation.");
    }
    const message = stored.message;
    if (!stored.created) {
      if (!idsEqual(message.threadId, threadId)) {
        throw forbidden("Concurrent automated message does not match this booking thread.");
      }
      return {
        statusCode: 200,
        response: {
          ...message,
          threadId: message.threadId,
          reused: true,
          diagnostic: "Concurrent automated message reconciled.",
        },
      };
    }

    const sideEffectFailures = [];
    try {
      await this.threadRepository.updateThreadActivity({ threadId, direction: "OUTBOUND", eventAt: createdAt });
    } catch {
      sideEffectFailures.push("thread activity");
    }
    try {
      await this.realtimePublisher({
        ...message,
        threadId,
        platform: "DOMITS",
        metadata: resolvedPayload.metadata,
      });
    } catch {
      sideEffectFailures.push("realtime publish");
    }

    const diagnostic = sideEffectFailures.length
      ? `Message stored; post-insert side effects incomplete: ${sideEffectFailures.join(", ")}.`
      : null;

    return { statusCode: 201, response: { ...message, threadId, reused: false, diagnostic } };
  }

  // Called by the property-tasks Lambda when a task made from a guest message is completed. The ids come from a
  // task row, so the booking is loaded here and all three of host, guest and property must match it before
  // anything is stored. platformMessageId makes the message once per task, even if the task is completed again.
  async sendTaskCompletionMessage(payload) {
    if (!payload?.taskId || !payload?.bookingId || !payload?.hostId || !payload?.guestId || !payload?.propertyId) {
      throw badRequest("Task completion context is incomplete.");
    }
    const content = String(payload.content || "");
    if (!content.trim()) throw badRequest("Task completion message content is required.");

    const booking = await this.loadBookingOr404(payload.bookingId);
    if (!idsEqual(booking.hostid, payload.hostId)) {
      throw forbidden("Task host does not own this booking.");
    }
    if (!idsEqual(booking.guestid, payload.guestId)) {
      throw forbidden("Task guest is not the guest of this booking.");
    }
    if (!idsEqual(booking.property_id, payload.propertyId)) {
      throw forbidden("Task property does not match this booking.");
    }

    const metadata = JSON.stringify({ isAutomated: true, messageType: TASK_COMPLETION_MESSAGE_TYPE });
    const { threadId } = await this.resolveThread(
      {
        bookingId: booking.id,
        hostId: booking.hostid,
        guestId: booking.guestid,
        propertyId: booking.property_id,
        platform: "DOMITS",
        content,
        metadata,
      },
      booking.hostid,
      booking.guestid
    );

    const createdAt = Date.now();
    const message = await this.messageRepository.createMessageIfNotExists({
      threadId,
      senderId: booking.hostid,
      recipientId: booking.guestid,
      content,
      platformMessageId: `${TASK_COMPLETION_ID_PREFIX}${payload.taskId}`,
      metadata,
      deliveryStatus: "delivered",
      direction: "OUTBOUND",
      createdAt,
    });
    if (!message) {
      return { statusCode: 200, response: { threadId, reused: true, diagnostic: "Task completion message already sent." } };
    }

    const sideEffectFailures = [];
    try {
      await this.threadRepository.updateThreadActivity({ threadId, direction: "OUTBOUND", eventAt: createdAt });
    } catch {
      sideEffectFailures.push("thread activity");
    }
    try {
      await this.realtimePublisher({ ...message, threadId, platform: "DOMITS", metadata });
    } catch {
      sideEffectFailures.push("realtime publish");
    }

    const diagnostic = sideEffectFailures.length
      ? `Message stored; post-insert side effects incomplete: ${sideEffectFailures.join(", ")}.`
      : null;

    return { statusCode: 201, response: { ...message, threadId, reused: false, diagnostic } };
  }

  async markThreadRead(threadId, authenticatedUser) {
    if (!threadId) throw badRequest("threadId is required.");
    const thread = await this.threadRepository.getThreadById(threadId);
    await this.assertThreadAccess(thread, authenticatedUser);
    const updated = await this.messageRepository.markThreadMessagesRead(threadId, authenticatedUser.userId);
    return { statusCode: 200, response: { threadId, updated } };
  }

  async markThreadUnread(threadId, authenticatedUser) {
    if (!threadId) throw badRequest("threadId is required.");
    const thread = await this.threadRepository.getThreadById(threadId);
    await this.assertThreadAccess(thread, authenticatedUser);
    const message = await this.messageRepository.getLatestIncomingMessage(threadId, authenticatedUser.userId);
    if (!message) {
      return { statusCode: 200, response: { threadId, updated: 0 } };
    }
    const updated = await this.messageRepository.markMessageUnread(message.id);
    return { statusCode: 200, response: { threadId, updated } };
  }

  async closeThread(threadId, authenticatedUser) {
    if (!threadId) throw badRequest("threadId is required.");
    const thread = await this.threadRepository.getThreadById(threadId);
    const access = await this.assertThreadAccess(thread, authenticatedUser);
    if (access.role !== "host") throw forbidden("Only the host can close this conversation.");
    if (access.thread.status === "CLOSED") {
      return { statusCode: 200, response: { threadId, status: "CLOSED" } };
    }
    await this.threadRepository.updateThreadStatus(threadId, "CLOSED");
    return { statusCode: 200, response: { threadId, status: "CLOSED" } };
  }

  async getThreads(authenticatedUser) {
    const threads = await this.threadRepository.getThreadsForUser(authenticatedUser.userId);
    const visible = [];

    for (const thread of threads) {
      try {
        await this.assertThreadAccess(thread, authenticatedUser);
        visible.push(normalizeThread(thread));
      } catch (error) {
        if (error?.statusCode === 403 || error?.statusCode === 404) continue;
        throw error;
      }
    }

    const hiddenPlatforms = await this.findHiddenPlatforms(authenticatedUser);
    const bookingDetails = await this.findChannexBookingDetails(visible, authenticatedUser.userId);
    const shown = visible.filter(
      (t) =>
        !idsEqual(t.hostId, authenticatedUser.userId) ||
        !isThreadHidden(t.platform, bookingDetails[t.bookingId]?.bookingSource, hiddenPlatforms)
    );

    const unreadCounts = await this.messageRepository.getUnreadCountsForThreads(
      shown.map((t) => t.id),
      authenticatedUser.userId
    );

    return {
      statusCode: 200,
      response: shown.map((t) => ({
        ...t,
        unreadCount: unreadCounts[t.id] || 0,
        ...(t.platform === "CHANNEX" ? channexBookingDetails(bookingDetails[t.bookingId]) : {}),
      })),
    };
  }

  async findHiddenPlatforms(authenticatedUser) {
    if (!authenticatedUser.isHost) return new Set();
    try {
      return findHiddenPlatforms(await this.inboxChannelPreferences.listForHost(authenticatedUser.userId));
    } catch (error) {
      console.warn("Inbox channel preferences unavailable, showing every channel", {
        code: error?.code || error?.name || "UNKNOWN",
      });
      return new Set();
    }
  }

  async findChannexBookingDetails(threads, hostId) {
    const bookingIds = threads
      .filter((t) => t.platform === "CHANNEX" && t.bookingId && idsEqual(t.hostId, hostId))
      .map((t) => t.bookingId);
    if (bookingIds.length === 0) return {};

    return (await this.bookingRepository.findBookingDetailsForHostBookings({ hostId, bookingIds })) || {};
  }

  async getMessages(threadId, authenticatedUser) {
    if (!threadId) throw badRequest("threadId is required.");
    const thread = await this.threadRepository.getThreadById(threadId);
    await this.assertThreadAccess(thread, authenticatedUser);
    const messages = await this.messageRepository.getMessagesByThreadId(threadId);
    return {
      statusCode: 200,
      response: await this.attachmentSigner.signMessages(messages),
    };
  }

  async getMessagesByUsers(userId, recipientId, propertyId) {
    const thread = await this.threadRepository.findThread(userId, recipientId, propertyId);
    if (!thread) {
      return {
        statusCode: 200,
        response: [],
      };
    }
    const messages = await this.messageRepository.getMessagesByThreadId(thread.id);
    return {
      statusCode: 200,
      response: messages,
    };
  }
}

export default MessageService;
