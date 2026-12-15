import GuestEmailRepository from "../data/guestEmailRepository.js";
import ThreadRepository from "../data/threadRepository.js";
import { isEmailChannelOn, readReplyConfig, readReplyThreadId } from "../util/emailReplyAddress.js";
import { readNewText } from "../util/emailReplyText.js";
import { toSingleLine } from "../util/singleLine.js";
import GuestMessageNotifier from "./guestMessageNotifier.js";
import IngestionService from "./ingestionService.js";
import publishRealtimeMessage from "./publishRealtimeMessage.js";

const FAILED = "FAIL";
const PASSED = "PASS";
const NOT_EVALUATED = "GRAY";
const MAX_ATTACHMENT_NAMES = 10;
const MAX_TEXT_LENGTH = 10_000;

const normalizeAddress = (address) =>
  String(address ?? "")
    .trim()
    .toLowerCase();

const domainOf = (address) => normalizeAddress(address).split("@")[1];

const isSenderVerified = ({ from, returnPath, verdicts }) => {
  if (verdicts?.dmarc === PASSED) return true;
  if (verdicts?.dmarc !== NOT_EVALUATED) return false;
  if (verdicts.dkim === PASSED) return true;
  return verdicts.spf === PASSED && Boolean(domainOf(from)) && domainOf(from) === domainOf(returnPath);
};

const findRefusal = (email) => {
  if (email.isAutomatic) return "AUTOMATIC";
  if (email.verdicts?.spam === FAILED) return "SPAM";
  if (email.verdicts?.virus === FAILED) return "VIRUS";
  return isSenderVerified(email) ? null : "SENDER_NOT_VERIFIED";
};

const shorten = (text) => (text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH)}...` : text);

const buildContent = ({ text, attachmentNames = [] }) => {
  const names = attachmentNames
    .slice(0, MAX_ATTACHMENT_NAMES)
    .map((name) => toSingleLine(name))
    .filter(Boolean)
    .join(", ");
  return [shorten(readNewText(text)), names ? `[Attachments in the email, not shown here: ${names}]` : ""]
    .filter(Boolean)
    .join("\n\n");
};

const ignore = (email, reason) => {
  console.warn(JSON.stringify({ event: "GUEST_EMAIL_IGNORED", emailId: email.id, reason }));
  return { status: "IGNORED", reason };
};

export default class GuestEmailReplyService {
  constructor({
    isEnabled = isEmailChannelOn,
    replyConfig = readReplyConfig,
    threads = new ThreadRepository(),
    guestEmails = new GuestEmailRepository(),
    ingestion = new IngestionService(),
    publish = publishRealtimeMessage,
    guestMessageNotifier = new GuestMessageNotifier(),
  } = {}) {
    this.isEnabled = isEnabled;
    this.replyConfig = replyConfig;
    this.threads = threads;
    this.guestEmails = guestEmails;
    this.ingestion = ingestion;
    this.publish = publish;
    this.guestMessageNotifier = guestMessageNotifier;
  }

  async receive(email) {
    if (!this.isEnabled()) return ignore(email, "SWITCHED_OFF");
    const refusal = findRefusal(email);
    if (refusal) return ignore(email, refusal);

    const thread = await this.findThread(email.to);
    if (!thread) return ignore(email, "NO_CONVERSATION");
    if (!(await this.isFromGuest(email, thread))) return ignore(email, "OTHER_SENDER");

    const content = buildContent(email);
    if (!content) return ignore(email, "EMPTY");

    const message = {
      platformMessageId: email.id,
      senderId: thread.guestId,
      recipientId: thread.hostId,
      content,
      externalCreatedAt: email.receivedAt,
      direction: "INBOUND",
      externalSenderType: "GUEST",
      metadata: { channel: "EMAIL" },
    };
    const { storedInboundMessages } = await this.ingestion.storeMessages(thread, [message]);
    const [stored] = storedInboundMessages;
    if (!stored) return ignore(email, "ALREADY_STORED");

    await this.tellHost(thread, message, stored);
    return { status: "STORED", threadId: thread.id };
  }

  async findThread(addresses) {
    const config = this.replyConfig();
    const threadId = addresses.map((address) => readReplyThreadId(address, config)).find(Boolean);
    const thread = threadId ? await this.threads.getThreadById(threadId) : null;
    return thread?.platform === "DOMITS" ? thread : null;
  }

  async isFromGuest(email, { guestId, bookingId }) {
    const guestEmail = normalizeAddress(await this.guestEmails.getGuestEmail({ guestId, bookingId }));
    return guestEmail !== "" && guestEmail === normalizeAddress(email.from);
  }

  async tellHost(thread, message, stored) {
    try {
      await this.publish({
        ...message,
        id: stored.messageId,
        threadId: thread.id,
        propertyId: thread.propertyId ?? null,
        createdAt: stored.createdAt,
        platform: thread.platform,
      });
    } catch (error) {
      console.error(
        JSON.stringify({ event: "GUEST_EMAIL_PUBLISH_FAILED", messageId: stored.messageId, code: error?.name })
      );
    }
    await this.guestMessageNotifier.notify({
      messageId: stored.messageId,
      threadId: thread.id,
      hostId: thread.hostId,
      propertyId: thread.propertyId ?? null,
      createdAt: stored.createdAt,
    });
  }
}
