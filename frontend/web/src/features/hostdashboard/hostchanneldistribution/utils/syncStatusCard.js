import { PLATFORMS } from "./distributionStates";
import { ENGLISH_TEXTS, fillIn } from "./distributionTexts";

// Texts and formats of the Sync status card (#4294, channex_sync_status_card_design.md). Host text never names the
// company behind Domits; platforms (Booking.com, Airbnb, Vrbo) are named only where the backend could name them.
// The texts and the date locale come from the language file (#4312); without `texts` they are English.

export const CALENDAR_PRICING_PATH = "/hostdashboard/calendar-pricing";

const PILL_TONES = { IN_SYNC: "success", SENDING: "pending", NEEDS_ATTENTION: "error" };

// Same badge styles as the platform cards: green like Live, yellow like Syncing…, red like Needs attention.
export const describeSyncPill = (state, texts = ENGLISH_TEXTS) => {
  const key = Object.hasOwn(PILL_TONES, state) ? state : "SENDING";
  return { label: texts.sync.pills[key], tone: PILL_TONES[key] };
};

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (ms) => {
  const day = new Date(ms);
  day.setHours(0, 0, 0, 0);
  return day.getTime();
};
const daysBetween = (earlier, later) => Math.round((startOfDay(later) - startOfDay(earlier)) / DAY_MS);
// Dates in the language of the texts: "12 Dec", "14:32" in English.
const timeOf = (ms, locale) => new Date(ms).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
const dayMonthOf = (date, locale) => date.toLocaleDateString(locale, { day: "numeric", month: "short" });

export const formatSyncTime = (ms, now = Date.now(), texts = ENGLISH_TEXTS) => {
  if (!ms) return "–";
  const days = daysBetween(ms, now);
  if (days === 0) return fillIn(texts.sync.today, { time: timeOf(ms, texts.locale) });
  if (days === 1) return fillIn(texts.sync.yesterday, { time: timeOf(ms, texts.locale) });
  return dayMonthOf(new Date(ms), texts.locale);
};

// The outbox stores dates as numbers like 20270103.
const dateOfNumber = (value) => {
  const text = String(value);
  return new Date(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8)));
};
const monthOf = (date, locale) => date.toLocaleDateString(locale, { month: "short" });

export const formatDateRange = (dateFrom, dateTo, texts = ENGLISH_TEXTS) => {
  const { locale } = texts;
  const from = dateOfNumber(dateFrom);
  const to = dateOfNumber(dateTo);
  if (from.getTime() === to.getTime()) return dayMonthOf(from, locale);
  const sameMonth = from.getMonth() === to.getMonth() && from.getFullYear() === to.getFullYear();
  if (sameMonth) return `${from.getDate()}–${to.getDate()} ${monthOf(to, locale)}`;
  return `${dayMonthOf(from, locale)} – ${dayMonthOf(to, locale)}`;
};

export const platformNameOf = (otaCode) => PLATFORMS.find((platform) => platform.otaCode === otaCode)?.name ?? otaCode;

const PRICE_TYPES = ["rates", "restrictions"];

// NOT_SENT is a Domits-side problem the team's alarm already reports, so the host gets no task.
export const describeProblem = ({ changeTypes, dateFrom, dateTo, kind, otaCode }, texts = ENGLISH_TEXTS) => {
  const t = texts.sync;
  const dates = formatDateRange(dateFrom, dateTo, texts);
  if (kind === "NOT_SENT") return { text: fillIn(t.notSent, { dates }), link: null };
  const platform = otaCode ? platformNameOf(otaCode) : t.yourPlatforms;
  // A save of price and availability together is told as prices: that is what the host fixes first.
  if (changeTypes.some((type) => PRICE_TYPES.includes(type))) {
    return {
      text: fillIn(t.pricesRefused, { dates, platform }),
      link: { label: t.pricesLink, to: CALENDAR_PRICING_PATH },
    };
  }
  return {
    text: fillIn(t.availabilityRefused, { dates, platform }),
    link: { label: t.availabilityLink, to: CALENDAR_PRICING_PATH },
  };
};

const SENT_TONES = { DONE: "done", SENDING: "pending", FAILED: "failed" };
// REFUSED: the import is re-run by the team (runbook); the refusal is logged for the alarm.
// ADD_YOURSELF: no import through the channel manager for that platform.
const BOOKING_TONES = { DONE: "done", REFUSED: "failed", ADD_YOURSELF: "info" };

// platformName is the platform that was connected: the add-yourself check names it (Vrbo, Agoda, Hopper Homes).
export const describeCheck = (check, value, texts = ENGLISH_TEXTS, platformName = "") => {
  const labels = texts.sync.checks;
  if (check === "bookings") {
    const key = Object.hasOwn(BOOKING_TONES, value) ? value : "DONE";
    return { label: fillIn(labels[`bookings${key}`], { platform: platformName }), tone: BOOKING_TONES[key] };
  }
  const key = Object.hasOwn(SENT_TONES, value) ? value : "SENDING";
  return { label: labels[`${check}${key}`], tone: Object.hasOwn(SENT_TONES, value) ? SENT_TONES[value] : "pending" };
};

export const describeConnectedAgo = (platformName, connectedAt, now = Date.now(), texts = ENGLISH_TEXTS) => {
  const days = daysBetween(connectedAt, now);
  if (days === 0) return fillIn(texts.sync.connectedToday, { platform: platformName });
  if (days === 1) return fillIn(texts.sync.connectedYesterday, { platform: platformName });
  return fillIn(texts.sync.connectedDaysAgo, { platform: platformName, days });
};
