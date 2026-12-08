import BookingRepository from "../data/bookingRepository.js";
import HostEmailRepository from "../data/hostEmailRepository.js";
import HostNotificationSettingRepository from "../data/hostNotificationSettingRepository.js";
import InboxChannelPreferenceRepository from "../data/inboxChannelPreferenceRepository.js";
import MessageRepository from "../data/messageRepository.js";
import ThreadRepository from "../data/threadRepository.js";
import { withinTimeLimit } from "../util/timeLimit.js";
import { isGuestMessageEmailOn } from "./guestMessageEmailSetting.js";
import { findHiddenPlatforms, isThreadHidden } from "./inboxPlatforms.js";

const NOTIFICATION_TIMEOUT_MS = 3000;
const ONE_EMAIL_PER_MS = 60 * 60 * 1000;
const MAX_TITLE_LENGTH = 80;
const INBOX_URL = "https://www.domits.com/hostdashboard/messages";
const SETTINGS_URL = "https://www.domits.com/hostdashboard/settings/communication-preferences";

const isSwitchedOn = () => process.env.GUEST_MESSAGE_EMAIL_ENABLED === "true";

const failure = (code, text) => Object.assign(new Error(text), { code });

const describeProblem = (messageId, error) => {
  if (error?.code === "NOTIFICATION_TIMEOUT") return { event: "GUEST_MESSAGE_EMAIL_TIMED_OUT", messageId };
  return { event: "GUEST_MESSAGE_EMAIL_FAILED", messageId, code: error?.code || error?.name || "UNKNOWN" };
};

const toSingleLine = (title) =>
  String(title ?? "")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TITLE_LENGTH);

const buildEmail = (propertyTitle) => {
  const title = toSingleLine(propertyTitle);
  return {
    subject: title ? `New guest message about ${title}` : "New guest message",
    body: [
      "Hello,",
      title ? `A guest sent you a message about "${title}".` : "A guest sent you a message.",
      `Read and answer it in your inbox:\n${INBOX_URL}`,
      `You can turn these emails off in your settings:\n${SETTINGS_URL}`,
    ].join("\n\n"),
  };
};

export default class GuestMessageNotifier {
  constructor({
    isEnabled = isSwitchedOn,
    messages = new MessageRepository(),
    settings = new HostNotificationSettingRepository(),
    bookings = new BookingRepository(),
    emails = new HostEmailRepository(),
    channels = new InboxChannelPreferenceRepository(),
    threads = new ThreadRepository(),
  } = {}) {
    this.isEnabled = isEnabled;
    this.messages = messages;
    this.settings = settings;
    this.bookings = bookings;
    this.emails = emails;
    this.channels = channels;
    this.threads = threads;
  }

  async notify(message) {
    if (!this.isEnabled()) return;
    try {
      await withinTimeLimit(this.emailHost(message), NOTIFICATION_TIMEOUT_MS, () =>
        failure("NOTIFICATION_TIMEOUT", "The guest message email took too long.")
      );
    } catch (error) {
      console.error(JSON.stringify(describeProblem(message.messageId, error)));
    }
  }

  async emailHost({ messageId, threadId, hostId, propertyId, createdAt }) {
    const alreadyEmailed = await this.messages.hasOlderUnreadMessage({
      messageId,
      threadId,
      recipientId: hostId,
      createdAt,
      since: createdAt - ONE_EMAIL_PER_MS,
    });
    if (alreadyEmailed) return;
    if (!isGuestMessageEmailOn(await this.settings.findForHost(hostId))) return;
    if (await this.isHiddenInInbox(hostId, threadId)) return;

    const [toEmail, propertyTitle] = await Promise.all([
      this.emails.getHostEmail(hostId),
      this.bookings.getPropertyTitle(propertyId),
    ]);
    if (!toEmail) throw failure("HOST_EMAIL_MISSING", "The host has no email address.");

    await this.emails.send({ toEmail, ...buildEmail(propertyTitle) });
  }
  async isHiddenInInbox(hostId, threadId) {
    const hiddenPlatforms = findHiddenPlatforms(await this.channels.listForHost(hostId));
    if (hiddenPlatforms.size === 0) return false;

    const thread = await this.threads.getThreadById(threadId);
    if (!thread) return false;

    const bookingSource = thread.bookingId
      ? (await this.bookings.findBookingDetailsForHostBookings({ hostId, bookingIds: [thread.bookingId] }))[
          thread.bookingId
        ]?.bookingSource
      : null;
    return isThreadHidden(thread.platform, bookingSource, hiddenPlatforms);
  }
}
