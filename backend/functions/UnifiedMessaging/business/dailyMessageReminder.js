import BookingRepository from "../data/bookingRepository.js";
import HostEmailRepository from "../data/hostEmailRepository.js";
import HostNotificationSettingRepository from "../data/hostNotificationSettingRepository.js";
import InboxChannelPreferenceRepository from "../data/inboxChannelPreferenceRepository.js";
import MessageRepository from "../data/messageRepository.js";
import { isUnansweredMessageEmailOn } from "./guestMessageEmailSetting.js";
import { INBOX_URL, SETTINGS_URL } from "./hostEmailLinks.js";
import { findHiddenPlatforms, isThreadHidden } from "./inboxPlatforms.js";
import { withinTimeLimit } from "../util/timeLimit.js";
import { previousDayInAmsterdam } from "../util/amsterdamDay.js";

const HOSTS_AT_A_TIME = 5;
const HOST_TIME_LIMIT_MS = 10000;
const STOP_WHEN_LEFT_MS = 15000;

const isSwitchedOn = () => process.env.DAILY_MESSAGE_REMINDER_ENABLED === "true";

const failure = (code, text) => Object.assign(new Error(text), { code });

const describeProblem = (hostId, error) => {
  if (error?.code === "REMINDER_TIMEOUT") return { event: "DAILY_MESSAGE_REMINDER_TIMED_OUT", hostId };
  return { event: "DAILY_MESSAGE_REMINDER_FAILED", hostId, code: error?.code || error?.name || "UNKNOWN" };
};

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

const buildEmail = (conversations) => {
  const unread = conversations.reduce((total, conversation) => total + conversation.unread, 0);
  return {
    subject: "You have unanswered guest messages",
    body: [
      "Hello,",
      `Yesterday you got ${plural(unread, "unread guest message")} in ${plural(conversations.length, "conversation")}.`,
      `Read and answer them in your inbox:\n${INBOX_URL}`,
      `You can turn this daily email off in your settings:\n${SETTINGS_URL}`,
    ].join("\n\n"),
  };
};

const groupByHost = (conversations) =>
  conversations.reduce((hosts, conversation) => {
    hosts.set(conversation.hostId, [...(hosts.get(conversation.hostId) ?? []), conversation]);
    return hosts;
  }, new Map());

export default class DailyMessageReminder {
  constructor({
    isEnabled = isSwitchedOn,
    now = Date.now,
    messages = new MessageRepository(),
    settings = new HostNotificationSettingRepository(),
    channels = new InboxChannelPreferenceRepository(),
    bookings = new BookingRepository(),
    emails = new HostEmailRepository(),
  } = {}) {
    this.isEnabled = isEnabled;
    this.now = now;
    this.messages = messages;
    this.settings = settings;
    this.channels = channels;
    this.bookings = bookings;
    this.emails = emails;
  }

  async run({ timeLeft = () => Infinity } = {}) {
    const summary = { hosts: 0, emailed: 0, failed: 0, notReached: 0 };
    if (!this.isEnabled()) return summary;

    const yesterday = previousDayInAmsterdam(this.now());
    const hosts = [...groupByHost(await this.messages.findUnreadGuestConversations(yesterday))];
    summary.hosts = hosts.length;

    for (let start = 0; start < hosts.length; start += HOSTS_AT_A_TIME) {
      if (timeLeft() < STOP_WHEN_LEFT_MS) {
        summary.notReached = hosts.length - start;
        break;
      }
      const batch = hosts.slice(start, start + HOSTS_AT_A_TIME);
      const results = await Promise.allSettled(
        batch.map(([hostId, conversations]) =>
          withinTimeLimit(this.remindHost(hostId, conversations), HOST_TIME_LIMIT_MS, () =>
            failure("REMINDER_TIMEOUT", "The reminder for one host took too long.")
          )
        )
      );
      results.forEach((result, index) => {
        if (result.status === "fulfilled") {
          if (result.value) summary.emailed += 1;
          return;
        }
        summary.failed += 1;
        console.error(JSON.stringify(describeProblem(batch[index][0], result.reason)));
      });
    }

    console.info(JSON.stringify({ event: "DAILY_MESSAGE_REMINDER_DONE", ...summary }));
    return summary;
  }

  async remindHost(hostId, conversations) {
    if (!isUnansweredMessageEmailOn(await this.settings.findForHost(hostId))) return false;

    const visible = await this.withoutHiddenChannels(hostId, conversations);
    if (visible.length === 0) return false;

    const toEmail = await this.emails.getHostEmail(hostId);
    if (!toEmail) throw failure("HOST_EMAIL_MISSING", "The host has no email address.");

    await this.emails.send({ toEmail, ...buildEmail(visible) });
    return true;
  }

  async withoutHiddenChannels(hostId, conversations) {
    const hiddenPlatforms = findHiddenPlatforms(await this.channels.listForHost(hostId));
    if (hiddenPlatforms.size === 0) return conversations;

    const bookingIds = conversations
      .filter((conversation) => conversation.platform === "CHANNEX" && conversation.bookingId)
      .map((conversation) => conversation.bookingId);
    const bookingDetails =
      bookingIds.length > 0 ? await this.bookings.findBookingDetailsForHostBookings({ hostId, bookingIds }) : {};

    return conversations.filter(
      (conversation) =>
        !isThreadHidden(conversation.platform, bookingDetails[conversation.bookingId]?.bookingSource, hiddenPlatforms)
    );
  }
}
