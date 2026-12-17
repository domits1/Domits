import { PLATFORMS } from "./distributionStates";

// Texts and formats of the Sync status card (#4294, channex_sync_status_card_design.md). Host text never names the
// company behind Domits; platforms (Booking.com, Airbnb, Vrbo) are named only where the backend could name them.

export const CALENDAR_PRICING_PATH = "/hostdashboard/calendar-pricing";

const PILLS = {
  IN_SYNC: { label: "All in sync", tone: "success" },
  SENDING: { label: "Sending changes…", tone: "pending" },
  NEEDS_ATTENTION: { label: "Needs attention", tone: "error" },
};

// Same badge styles as the platform cards: green like Live, yellow like Syncing…, red like Needs attention.
export const describeSyncPill = (state) => PILLS[state] ?? PILLS.SENDING;

const DAY_MS = 24 * 60 * 60 * 1000;
// English texts, so English dates: "12 Dec", "14:32".
const LOCALE = "en-GB";

const startOfDay = (ms) => {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};
const daysBetween = (earlier, later) => Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);
const timeOf = (ms) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
const dayMonthOf = (date) => date.toLocaleDateString(LOCALE, { day: "numeric", month: "short" });

export const formatSyncTime = (ms, now = Date.now()) => {
  if (!ms) return "–";
  const days = daysBetween(ms, now);
  if (days === 0) return `Today, ${timeOf(ms)}`;
  if (days === 1) return `Yesterday, ${timeOf(ms)}`;
  return dayMonthOf(new Date(ms));
};

// The outbox stores dates as numbers like 20270103.
const dateOfNumber = (value) => {
  const text = String(value);
  return new Date(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8)));
};
const monthOf = (date) => date.toLocaleDateString(LOCALE, { month: "short" });

export const formatDateRange = (dateFrom, dateTo) => {
  const from = dateOfNumber(dateFrom);
  const to = dateOfNumber(dateTo);
  if (from.getTime() === to.getTime()) return dayMonthOf(from);
  const sameMonth = from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear();
  if (sameMonth) return `${from.getDate()}–${to.getDate()} ${monthOf(to)}`;
  return `${dayMonthOf(from)} – ${dayMonthOf(to)}`;
};

export const platformNameOf = (otaCode) => PLATFORMS.find((platform) => platform.otaCode === otaCode)?.name ?? otaCode;

const PRICE_TYPES = ["rates", "restrictions"];

// NOT_SENT is a Domits-side problem the team's alarm already reports, so the host gets no task.
export const describeProblem = ({ changeTypes, dateFrom, dateTo, kind, otaCode }) => {
  const dates = formatDateRange(dateFrom, dateTo);
  if (kind === "NOT_SENT") {
    return {
      text: `Changes for ${dates} could not be sent yet. Our team has been notified; you don't need to do anything.`,
      link: null,
    };
  }
  const refusedBy = otaCode ? platformNameOf(otaCode) : "your platforms";
  // A save of price and availability together is told as prices: that is what the host fixes first.
  if (changeTypes.some((type) => PRICE_TYPES.includes(type))) {
    return {
      text: `Prices for ${dates} were not accepted by ${refusedBy}.`,
      link: { label: "Check the price in Calendar and Pricing →", to: CALENDAR_PRICING_PATH },
    };
  }
  return {
    text: `Availability for ${dates} was not accepted by ${refusedBy}.`,
    link: { label: "Check these dates in Calendar and Pricing →", to: CALENDAR_PRICING_PATH },
  };
};

const SENT_CHECKS = {
  prices: { DONE: "Prices sent", SENDING: "Prices sending…", FAILED: "Prices not sent yet" },
  availability: { DONE: "Availability sent", SENDING: "Availability sending…", FAILED: "Availability not sent yet" },
};
const SENT_TONES = { DONE: "done", SENDING: "pending", FAILED: "failed" };
const BOOKING_CHECKS = {
  DONE: { label: "Existing bookings imported", tone: "done" },
  // The import is re-run by the team (runbook); the refusal is logged for the alarm.
  REFUSED: { label: "Existing bookings not imported yet. Our team has been notified.", tone: "failed" },
  // Vrbo has no import through the channel manager.
  ADD_YOURSELF: { label: "Add your existing Vrbo bookings yourself", tone: "info" },
};

export const describeCheck = (check, value) => {
  if (check === "bookings") return BOOKING_CHECKS[value] ?? BOOKING_CHECKS.DONE;
  return { label: SENT_CHECKS[check][value] ?? SENT_CHECKS[check].SENDING, tone: SENT_TONES[value] ?? "pending" };
};

export const describeConnectedAgo = (platformName, connectedAt, now = Date.now()) => {
  const days = daysBetween(connectedAt, now);
  if (days === 0) return `${platformName}, connected today`;
  if (days === 1) return `${platformName}, connected yesterday`;
  return `${platformName}, connected ${days} days ago`;
};
