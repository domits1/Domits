const ZONE = "Europe/Amsterdam";
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const localParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const offsetAt = (ms) => {
  const parts = Object.fromEntries(localParts.formatToParts(new Date(ms)).map(({ type, value }) => [type, value]));
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return asUtc - (ms - (ms % 1000));
};

const startOfDay = (ms) => {
  const local = ms + offsetAt(ms);
  const localMidnight = local - (local % ONE_DAY_MS);
  return localMidnight - offsetAt(localMidnight - offsetAt(ms));
};

export const previousDayInAmsterdam = (now) => {
  const until = startOfDay(now);
  return { since: startOfDay(until - 1), until };
};
