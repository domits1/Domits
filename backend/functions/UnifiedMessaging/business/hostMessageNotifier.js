import BookingRepository from "../data/bookingRepository.js";
import GuestEmailRepository from "../data/guestEmailRepository.js";
import HostEmailRepository from "../data/hostEmailRepository.js";
import MessageRepository from "../data/messageRepository.js";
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

const buildEmail = ({ propertyTitle, content, attachments, hasAccount }) => {
  const title = toSingleLine(propertyTitle);
  const hasAttachments = Boolean(parseStoredAttachments(attachments)?.length);
  return {
    subject: title ? `New message about ${title}` : "New message from your host",
    body: [
      ANSWER_ABOVE_LINE,
      title ? `Your host sent you a message about "${title}":` : "Your host sent you a message:",
      String(content ?? "").trim(),
      hasAttachments ? "Your host sent an attachment." : "",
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
    bookings = new BookingRepository(),
    guestEmails = new GuestEmailRepository(),
    emails = new HostEmailRepository(),
  } = {}) {
    this.isEnabled = isEnabled;
    this.replyConfig = replyConfig;
    this.messages = messages;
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

  async emailGuest({ messageId, threadId, guestId, bookingId, propertyId, content, attachments, createdAt }) {
    const replyTo = createReplyAddress(threadId, this.replyConfig());
    const hasAccount = hasProfile(guestId);
    if (hasAccount && (await this.wasJustEmailed({ messageId, threadId, guestId, createdAt }))) return;

    const [toEmail, propertyTitle] = await Promise.all([
      this.guestEmails.getGuestEmail({ guestId, bookingId }),
      this.bookings.getPropertyTitle(propertyId),
    ]);
    if (!toEmail) throw failure("GUEST_EMAIL_MISSING", "The guest has no email address.");

    await this.emails.send({ toEmail, replyTo, ...buildEmail({ propertyTitle, content, attachments, hasAccount }) });
  }

  async wasJustEmailed({ messageId, threadId, guestId, createdAt }) {
    return this.messages.hasOlderUnreadMessage({
      messageId,
      threadId,
      recipientId: guestId,
      createdAt,
      since: createdAt - ONE_EMAIL_PER_MS,
    });
  }
}
