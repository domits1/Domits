import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import PropTypes from "prop-types";
import ChatMessage from "./ChatMessage";
import BookingTab from "./BookingTab";
import MessageToast from "./MessageToast";
import { useSendMessage } from "../../features/hostdashboard/hostmessages/hooks/useSendMessage";
import { useFetchMessages } from "../../features/hostdashboard/hostmessages/hooks/useFetchMessages";
import ChatUploadAttachment from "../../features/hostdashboard/hostmessages/components/chatUploadAttachment";
import AttachmentChip from "../../features/hostdashboard/hostmessages/components/AttachmentChip";
import Icon from "@mdi/react";
import { mdiClose } from "@mdi/js";
import { FaPaperPlane, FaArrowLeft } from "react-icons/fa";
import { useAuth } from "../../features/hostdashboard/hostmessages/hooks/useAuth";
import { getMessageCapabilities } from "./messageCapabilities";
import { extractFileUrls } from "../../features/hostdashboard/hostmessages/utils/extractFileUrls";
import { findDomitsOnlyReason, isWhatsAppMessage } from "../../utils/messageChannel";

import fallbackAvatar from "./domits-logo.jpg";

const getOtherPartyName = (selfUserId, contactId, contactName) => {
  if (!contactName) return "Unknown";
  if (!selfUserId || !contactId) return contactName;
  return contactName;
};

const NEAR_BOTTOM_PX = 40;
const DOMITS_ONLY_NOTES = {
  DISCONNECTED: "Your WhatsApp is not connected, so the guest only gets your reply on Domits.",
  TOO_OLD: "The guest's last WhatsApp message is more than 24 hours old, so the guest only gets your reply on Domits.",
};

const releasePreview = (previewUrl) => {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
};

const getMessageKey = (message) => {
  if (!message) return "message-unknown";
  if (message.id) return String(message.id);
  if (message.clientId) return String(message.clientId);
  const sender = message.userId || message.senderId || "unknown";
  const recipient = message.recipientId || "unknown";
  const time = message.createdAt || message.time || "";
  const text = String(message.text || message.content || "").slice(0, 40);
  return `${sender}-${recipient}-${time}-${text}`;
};

const isUnsentMessageOfOtherConversation = (message, contactId, threadId) => {
  if (!message.retryPayload) return false;
  const isOtherRecipient = String(message.recipientId) !== String(contactId);
  const isOtherThread = Boolean(message.threadId) && String(message.threadId) !== String(threadId || "");
  return isOtherRecipient || isOtherThread;
};

const getSignedFileUrls = (result) => extractFileUrls(result?.saved?.attachments);

const buildSettledMessage = (pending, result, fallbackPlatform) => {
  const saved = result?.saved || {};
  const signedFileUrls = getSignedFileUrls(result);
  return {
    ...pending,
    id: saved.id || pending.id,
    fileUrls: signedFileUrls.length > 0 ? signedFileUrls : pending.fileUrls,
    createdAt: saved.createdAt ? new Date(saved.createdAt).toISOString() : pending.createdAt,
    threadId: saved.threadId || pending.threadId,
    bookingId: saved.bookingId || pending.bookingId,
    platform: saved.platform || fallbackPlatform,
    metadata: saved.metadata ?? pending.metadata,
    deliveryStatus: result.success ? saved.deliveryStatus : "failed",
  };
};

const ChatScreen = ({
  userId,
  contactId,
  contactName,
  contactImage,
  threadId,
  propertyId,
  bookingId = null,
  platform = "DOMITS",
  integrationAccountId = null,
  externalThreadId = null,
  onBack,
  onClose,
  dashboardType,
  capabilities: providedCapabilities = null,
  handleContactListMessage,
  onCreateTask,
  testMessages = [],
  bookingInDetailsPanel = false,
  isWhatsAppConnected = null,
}) => {
  const { accessToken } = useAuth();
  const capabilities = useMemo(
    () => providedCapabilities || getMessageCapabilities(dashboardType),
    [dashboardType, providedCapabilities]
  );

  const [newMessage, setNewMessage] = useState("");
  const [error, setError] = useState("");
  const [showToast, setShowToast] = useState(false);
  const [toastText, setToastText] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [showPreviewPopover, setShowPreviewPopover] = useState(false);
  const uploadedFileUrls = useMemo(() => attachments.map((attachment) => attachment.url), [attachments]);
  const imageAttachments = useMemo(
    () => attachments.filter((attachment) => attachment.type?.startsWith("image/")),
    [attachments]
  );
  const isPreviewOpen = showPreviewPopover && imageAttachments.length > 0;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const messagePreviewsRef = useRef(new Map());

  const releaseMessagePreviews = (messageId) => {
    messagePreviewsRef.current.get(messageId)?.forEach(releasePreview);
    messagePreviewsRef.current.delete(messageId);
  };

  const [localMessages, setLocalMessages] = useState([]);
  const [retryingIds, setRetryingIds] = useState({});
  const [retryOverrides, setRetryOverrides] = useState({});
  const retryingRef = useRef(new Set());

  const { sendMessage, retryMessage, sending } = useSendMessage(userId, accessToken);
  const { fetchMessages, refreshAttachments, messagesByRecipient, messagesByThread } = useFetchMessages(userId);

  const scrollContainerRef = useRef(null);
  const messagesEndRef = useRef(null);
  const lastFetchKeyRef = useRef("");
  const isNearBottomRef = useRef(true);

  const resolvedContactId = contactId || null;
  const resolvedPlatform = String(platform || "DOMITS").toUpperCase();
  const isWhatsApp = resolvedPlatform === "WHATSAPP";
  // Only a Domits conversation has a Domits guest id, and a task needs the booking and the property to link to.
  const canCreateTask =
    typeof onCreateTask === "function" &&
    dashboardType === "host" &&
    resolvedPlatform === "DOMITS" &&
    Boolean(resolvedContactId && bookingId && propertyId);

  const handleCreateTask = (message) =>
    onCreateTask({
      text: String(message?.text || message?.content || ""),
      guestId: resolvedContactId,
      bookingId,
      propertyId,
    });

  // An unsent upload belongs to the thread it was attached in; the next thread may not accept attachments.
  useEffect(() => {
    setAttachments([]);
    return () => attachmentsRef.current.forEach((attachment) => releasePreview(attachment.previewUrl));
  }, [resolvedContactId, threadId]);

  useEffect(() => {
    const previews = messagePreviewsRef.current;
    return () => {
      previews.forEach((previewUrls) => previewUrls.forEach(releasePreview));
      previews.clear();
    };
  }, []);

  useEffect(() => {
    if (!isPreviewOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setShowPreviewPopover(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isPreviewOpen]);

  useEffect(() => {
    if (!resolvedContactId) {
      setLocalMessages([]);
      lastFetchKeyRef.current = "";
      return;
    }

    const key = `${resolvedContactId}::${threadId || ""}::${bookingId || ""}::${propertyId || ""}`;
    if (lastFetchKeyRef.current === key) return;
    lastFetchKeyRef.current = key;

    fetchMessages(resolvedContactId, threadId || null, {
      bookingId: bookingId || null,
      propertyId: propertyId || null,
      accessToken,
    });
  }, [accessToken, bookingId, fetchMessages, propertyId, resolvedContactId, threadId]);

  const mergedMessages = useMemo(() => {
    const base = threadId ? messagesByThread?.[threadId] : messagesByRecipient?.[resolvedContactId];
    const baseArr = Array.isArray(base) ? base : [];

    const extras = Array.isArray(testMessages) ? testMessages : [];
    const visibleLocalMessages = localMessages.filter(
      (m) => !isUnsentMessageOfOtherConversation(m, resolvedContactId, threadId)
    );
    const merged = [...baseArr, ...visibleLocalMessages, ...extras];

    const uniq = [];
    const seen = new Set();
    for (const m of merged) {
      const id =
        m.id ||
        `${m.userId || m.senderId}-${m.recipientId}-${m.createdAt || m.time}-${m.text || m.content || ""}`.slice(
          0,
          140
        );
      if (seen.has(id)) continue;
      seen.add(id);
      uniq.push(m.id && retryOverrides[m.id] ? { ...m, ...retryOverrides[m.id] } : m);
    }

    return uniq.sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
  }, [messagesByRecipient, messagesByThread, resolvedContactId, threadId, localMessages, retryOverrides, testMessages]);

  const computeNearBottom = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return true;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    return distance < NEAR_BOTTOM_PX;
  }, []);

  const scrollToBottom = useCallback((behavior = "auto") => {
    messagesEndRef.current?.scrollIntoView({ behavior, block: "end" });
  }, []);

  const handleScroll = useCallback(() => {
    isNearBottomRef.current = computeNearBottom();
  }, [computeNearBottom]);

  useEffect(() => {
    if (!resolvedContactId) return;
    if (isNearBottomRef.current) requestAnimationFrame(() => scrollToBottom("auto"));
  }, [mergedMessages, resolvedContactId, scrollToBottom]);

  const handleSendMessage = async () => {
    if (!resolvedContactId) return;
    if (!newMessage.trim() && uploadedFileUrls.length === 0) return;

    const effectivePropertyId = propertyId ?? null;

    const isGuest = dashboardType === "guest";
    const rolesComeFromThread = Boolean(threadId);
    const dashboardHostId = isGuest ? resolvedContactId : userId;
    const dashboardGuestId = isGuest ? userId : resolvedContactId;
    const hostId = rolesComeFromThread ? null : dashboardHostId;
    const guestId = rolesComeFromThread ? null : dashboardGuestId;

    const nowIso = new Date().toISOString();

    const makeClientId = () => {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
      }
      if (typeof crypto !== "undefined" && crypto.getRandomValues) {
        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      }
      return String(Date.now());
    };

    const optimisticId = `tmp-${nowIso}-${makeClientId()}`;

    const sendOptions = {
      threadId: threadId || null,
      propertyId: effectivePropertyId,
      bookingId: bookingId || null,
      hostId,
      guestId,
      metadata: { isAutomated: false },
      platform: resolvedPlatform,
      integrationAccountId: integrationAccountId ?? null,
      externalThreadId: externalThreadId || resolvedContactId,
    };

    const optimistic = {
      id: optimisticId,
      userId,
      senderId: userId,
      recipientId: resolvedContactId,
      text: newMessage.trim(),
      content: newMessage.trim(),
      createdAt: nowIso,
      fileUrls: attachments.map((attachment) => attachment.previewUrl || attachment.url),
      threadId: threadId || null,
      propertyId: effectivePropertyId,
      bookingId: bookingId || null,
      isSent: true,
      platform: resolvedPlatform,
      deliveryStatus: "pending",
    };

    const localPreviewUrls = attachments.map((attachment) => attachment.previewUrl).filter(Boolean);
    if (localPreviewUrls.length > 0) messagePreviewsRef.current.set(optimisticId, localPreviewUrls);

    isNearBottomRef.current = true;
    setLocalMessages((prev) => [...prev, optimistic]);

    try {
      const result = await sendMessage(resolvedContactId, optimistic.text, uploadedFileUrls, sendOptions);

      const saved = result?.saved || {};
      if (!result?.success && !saved.id) throw new Error(result?.error || "send failed");

      const finalMsg = buildSettledMessage(optimistic, result, resolvedPlatform);
      if (getSignedFileUrls(result).length > 0) releaseMessagePreviews(optimisticId);

      setLocalMessages((prev) => prev.map((m) => (m.id === optimisticId ? finalMsg : m)));
      handleContactListMessage?.(finalMsg);

      clearComposer();

      if (!result.success) showSendFailedToast();
    } catch {
      const unsentMessage = {
        ...optimistic,
        deliveryStatus: "failed",
        retryPayload: {
          recipientId: resolvedContactId,
          text: optimistic.text,
          fileUrls: uploadedFileUrls,
          options: sendOptions,
        },
      };
      setLocalMessages((prev) => prev.map((m) => (m.id === optimisticId ? unsentMessage : m)));
      clearComposer();
      showSendFailedToast();
    }
  };

  const clearComposer = () => {
    setNewMessage("");
    setAttachments([]);
    setShowPreviewPopover(false);
  };

  const retrySavedMessage = async (message) => {
    const result = await retryMessage(message.id);
    const saved = result?.saved || {};
    const deliveryStatus = result?.success ? saved.deliveryStatus || "sent" : "failed";

    setRetryOverrides((prev) => ({
      ...prev,
      [message.id]: { deliveryStatus, errorCode: saved.errorCode ?? null, errorMessage: saved.errorMessage ?? null },
    }));

    if (!result?.success) showSendFailedToast();
  };

  const resendUnsavedMessage = async (message) => {
    const { recipientId, text, fileUrls, options } = message.retryPayload;
    const result = await sendMessage(recipientId, text, fileUrls, options);
    const saved = result?.saved || {};

    if (!result?.success && !saved.id) {
      showSendFailedToast();
      return;
    }

    const settledMessage = { ...buildSettledMessage(message, result, resolvedPlatform), retryPayload: undefined };
    if (getSignedFileUrls(result).length > 0) releaseMessagePreviews(message.id);
    setLocalMessages((prev) => prev.map((m) => (m.id === message.id ? settledMessage : m)));
    handleContactListMessage?.(settledMessage);

    if (!result.success) showSendFailedToast();
  };

  const handleAttachmentError = (message) =>
    refreshAttachments(resolvedContactId, message?.threadId || threadId || null, message?.id);

  const handleRetry = async (message) => {
    if (retryingRef.current.has(message.id)) return;
    retryingRef.current.add(message.id);
    setRetryingIds((prev) => ({ ...prev, [message.id]: true }));

    try {
      if (message.retryPayload) {
        await resendUnsavedMessage(message);
      } else {
        await retrySavedMessage(message);
      }
    } finally {
      retryingRef.current.delete(message.id);
      setRetryingIds((prev) => {
        const next = { ...prev };
        delete next[message.id];
        return next;
      });
    }
  };

  const showSendFailedToast = () => {
    setError("Failed to send message.");
    setToastText("Message failed to send");
    setShowToast(true);
  };

  const showUploadFailedToast = () => {
    setError("Failed to upload attachment.");
    setToastText("Attachment failed to upload");
    setShowToast(true);
  };

  const handleUploadComplete = (attachment) => setAttachments((prev) => [...prev, attachment]);

  const handleRemoveAttachment = (url) => {
    releasePreview(attachments.find((attachment) => attachment.url === url)?.previewUrl);
    setAttachments((prev) => prev.filter((attachment) => attachment.url !== url));
  };

  if (!resolvedContactId) {
    return (
      <div className="chat-screen">
        <div className="chat-empty-state">
          <h3>Select a conversation</h3>
          <p>Choose a contact to start chatting.</p>
        </div>
      </div>
    );
  }

  const headerName = getOtherPartyName(userId, resolvedContactId, contactName);
  const hasMessages = mergedMessages.length > 0;
  const domitsOnlyReason =
    dashboardType === "host" && resolvedPlatform === "DOMITS"
      ? findDomitsOnlyReason({ messages: mergedMessages, userId, isWhatsAppConnected, now: Date.now() })
      : null;
  const isEmptyThread = hasMessages === false;

  return (
    <div className="chat-screen">
      <div className="chat-header">
        <div className="chat-header-left">
          {onBack && (
            <button className="chat-back" onClick={onBack} aria-label="Back" type="button">
              <FaArrowLeft />
            </button>
          )}

          <img
            src={contactImage || fallbackAvatar}
            alt="Profile"
            className="chat-header-avatar"
            onError={(e) => {
              e.currentTarget.src = fallbackAvatar;
            }}
          />

          <div className="chat-header-text">
            <h3>{headerName}</h3>
            <p className="chat-status">{isWhatsApp ? "WhatsApp conversation" : "Active now"}</p>
          </div>
        </div>

        {onClose && (
          <button className="chat-close" onClick={onClose} aria-label="Close" type="button">
            ✕
          </button>
        )}
      </div>

      <div className="chat-body" ref={scrollContainerRef} onScroll={handleScroll}>
        {isEmptyThread ? (
          <div className="chat-thread-empty">
            <h4>No messages yet</h4>
            <p>Say hi to start the conversation.</p>
          </div>
        ) : (
          mergedMessages.map((message) => (
            <ChatMessage
              key={getMessageKey(message)}
              message={message}
              userId={userId}
              contactName={headerName}
              contactImage={contactImage}
              onRetry={handleRetry}
              onAttachmentError={handleAttachmentError}
              onCreateTask={canCreateTask ? handleCreateTask : undefined}
              isRetrying={Boolean(retryingIds[message.id])}
              channelLabel={resolvedPlatform === "DOMITS" && isWhatsAppMessage(message) ? "WhatsApp" : null}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="chat-footer">
        {isWhatsApp || bookingInDetailsPanel || !capabilities.canViewBookingContext ? null : (
          <details className="chat-booking-details">
            <summary>Reservation details</summary>
            <BookingTab
              userId={userId}
              contactId={resolvedContactId}
              contactName={headerName}
              dashboardType={dashboardType}
              bookingId={bookingId || null}
              propertyId={propertyId || null}
            />
          </details>
        )}

        <div className="chat-input">
          {domitsOnlyReason ? <p className="chat-channel-note">{DOMITS_ONLY_NOTES[domitsOnlyReason]}</p> : null}
          <div className="attachment-area">
            {attachments.length > 0 && (
              <ul className="attachment-chips" aria-label="Attachments">
                {attachments.map((attachment) => (
                  <AttachmentChip
                    key={attachment.url}
                    attachment={attachment}
                    onRemove={handleRemoveAttachment}
                    onPreview={() => setShowPreviewPopover((open) => !open)}
                  />
                ))}
              </ul>
            )}
          </div>

          <div className="message-input-container">
            <div className="message-input-wrapper">
              {capabilities.canUseAttachments && resolvedPlatform !== "CHANNEX" ? (
                <ChatUploadAttachment
                  key={`${resolvedContactId}::${threadId || ""}`}
                  onUploadComplete={handleUploadComplete}
                  onUploadError={showUploadFailedToast}
                />
              ) : null}
              <textarea
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                className="message-input-textarea"
                placeholder={isWhatsApp ? "Type a WhatsApp message" : "Type a message"}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if ((newMessage?.length || 0) <= 200) handleSendMessage();
                  }
                }}
              />
              <button
                onClick={handleSendMessage}
                className="message-input-send-button"
                disabled={sending}
                title="Send"
                type="button"
              >
                <FaPaperPlane />
              </button>
            </div>
          </div>

          {isPreviewOpen && (
            <div className="preview-popover" role="dialog" aria-label="Attachment previews">
              <div className="preview-popover-header">
                <h4>Attachments</h4>
                <button
                  className="preview-popover-close"
                  onClick={() => setShowPreviewPopover(false)}
                  aria-label="Close attachment previews"
                  type="button">
                  <Icon path={mdiClose} size={0.9} />
                </button>
              </div>
              <ul className="preview-popover-grid">
                {imageAttachments.map((attachment) => (
                  <li key={attachment.url} className="preview-item">
                    <img src={attachment.previewUrl || attachment.url} alt={attachment.name} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {error && showToast && <MessageToast message={toastText} type="error" onClose={() => setShowToast(false)} />}
    </div>
  );
};

ChatScreen.propTypes = {
  userId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  contactId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  contactName: PropTypes.string,
  contactImage: PropTypes.string,
  threadId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  propertyId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  bookingId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  platform: PropTypes.string,
  integrationAccountId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  externalThreadId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onBack: PropTypes.func,
  onClose: PropTypes.func,
  dashboardType: PropTypes.string,
  capabilities: PropTypes.object,
  handleContactListMessage: PropTypes.func,
  onCreateTask: PropTypes.func,
  testMessages: PropTypes.arrayOf(PropTypes.object),
  bookingInDetailsPanel: PropTypes.bool,
  isWhatsAppConnected: PropTypes.bool,
};

export default ChatScreen;
