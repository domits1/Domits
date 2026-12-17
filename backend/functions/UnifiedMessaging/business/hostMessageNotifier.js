import BookingRepository from "../data/bookingRepository.js";
import GuestEmailRepository from "../data/guestEmailRepository.js";
import HostEmailRepository from "../data/hostEmailRepository.js";
import MessageRepository from "../data/messageRepository.js";
import ThreadRepository from "../data/threadRepository.js";
import { createReplyAddress } from "../util/emailReplyAddress.js";
import { hasProfile } from "../util/guestProfile.js";
import { toSingleLine } from "../util/singleLine.js";
import { parseStoredAttachments } from "../util/storedAttachments.js";
import { withinTimeLimit } from "../util/timeLimit.js";

const NOTIFICATION_TIMEOUT_MS = 3000;
const ONE_EMAIL_PER_MS = 60 * 60 * 1000;
const GUEST_INBOX_URL = "https://www.domits.com/guestdashboard/messages";

export const ANSWER_ABOVE_LINE = "--- Write your answer above this line ---";

const isSwitchedOn = () => process.env.EMAIL_CHANNEL_ENABLED === "true";
const readReplyConfig = () => ({
  secret: process.env.EMAIL_REPLY_SECRET,
  domain: process.env.EMAIL_REPLY_DOMAIN,
});

const failure = (code, text) => Object.assign(new Error(text), { code });

const describeAttachment = (hasAccount) =>
  hasAccount
    ? "Your host sent an attachment. Open the conversation in Domits to see it."
    : "Your host sent an attachment that this email cannot show. Ask your host to send it in another way.";

const buildEmail = ({ propertyTitle, content, attachments, hasAccount }) => {
  const title = toSingleLine(propertyTitle);
  const hasAttachments = Boolean(parseStoredAttachments(attachments)?.length);
  return {
    subject: title ? `New message about ${title}` : "New message from your host",
    body: [
      ANSWER_ABOVE_LINE,
      title ? `Your host sent you a message about "${title}":` : "Your host sent you a message:",
      String(content ?? "").trim(),
      hasAttachments ? describeAttachment(hasAccount) : "",
      "You can answer this email to write back to your host.",
      hasAccount ? `Or open the conversation in Domits:\n${GUEST_INBOX_URL}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
  };
};

export default class HostMessageNotifier {
  constructor({
    isEnabled = isSwitchedOn,
    replyConfig = readReplyConfig,
    messages = new MessageRepository(),
    threads = new ThreadRepository(),
    bookings = new BookingRepository(),
    guestEmails = new GuestEmailRepository(),
    emails = new HostEmailRepository(),
  } = {}) {
    this.isEnabled = isEnabled;
    this.replyConfig = replyConfig;
    this.messages = messages;
    this.threads = threads;
    this.bookings = bookings;
    this.guestEmails = guestEmails;
    this.emails = emails;
  }

  async notify(message) {
    if (!this.isEnabled()) return;
    try {
      await withinTimeLimit(this.emailGuest(message), NOTIFICATION_TIMEOUT_MS, () =>
        failure("NOTIFICATION_TIMEOUT", "The host message email took too long.")
      );
    } catch (error) {
      const code = error?.code || error?.name || "UNKNOWN";
      console.error(JSON.stringify({ event: "HOST_MESSAGE_EMAIL_FAILED", messageId: message.messageId, code }));
    }
  }

  async emailGuest({ messageId, threadId, recipientId, content, attachments, createdAt }) {
    const replyTo = createReplyAddress(threadId, this.replyConfig());
    const { hostId, guestId, bookingId, propertyId } = await this.findConversation(threadId, recipientId);
    if (!bookingId && !(await this.messages.getLatestIncomingMessage(threadId, hostId))) {
      throw failure("NO_CONTACT_WITH_GUEST", "The guest has no booking here and never wrote to this host.");
    }

    const hasAccount = hasProfile(guestId);
    const since = createdAt - ONE_EMAIL_PER_MS;
    if (hasAccount && (await this.messages.hasUnreadEmailedMessage({ threadId, recipientId: guestId, since }))) return;

    const [toEmail, propertyTitle] = await Promise.all([
      this.guestEmails.getGuestEmail({ guestId, bookingId }),
      this.readPropertyTitle(propertyId),
    ]);
    if (!toEmail) throw failure("GUEST_EMAIL_MISSING", "The guest has no email address.");

    await this.emails.send({ toEmail, replyTo, ...buildEmail({ propertyTitle, content, attachments, hasAccount }) });
    await this.messages.markEmailed(messageId);
  }

  async findConversation(threadId, recipientId) {
    const thread = await this.threads.getThreadById(threadId);
    if (!thread || thread.guestId !== recipientId) {
      throw failure("RECIPIENT_IS_NOT_THE_GUEST", "The recipient is not the guest of this conversation.");
    }
    return thread;
  }

  async readPropertyTitle(propertyId) {
    try {
      return await this.bookings.getPropertyTitle(propertyId);
    } catch {
      return null;
    }
  }
}
