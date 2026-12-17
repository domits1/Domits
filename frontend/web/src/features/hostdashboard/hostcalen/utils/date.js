// UTC-safe helpers so month edges don't shift across timezones.
export const startOfMonthUTC = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
export const addMonthsUTC = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
export const subMonthsUTC = (d, n) => addMonthsUTC(d, -n);
export const addDaysUTC = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + n));
export const startOfDayUTC = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

// A week moves 7 days; a month or a year moves whole months, to the first of the month.
export const shiftCursor = (cursor, view, direction) => {
  if (view === "week") {
    return addDaysUTC(cursor, 7 * direction);
  }
  return addMonthsUTC(cursor, (view === "year" ? 12 : 1) * direction);
};

export const isSameMonthUTC = (a, b) =>
  a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth();

export const toKey = (d) => {
  const y = d.getUTCFullYear();
  const m = `${d.getUTCMonth() + 1}`.padStart(2, "0");
  const day = `${d.getUTCDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const MAX_WEEKDAY_RANGE_DAYS = 366;

const parseKey = (key) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ""));
  if (!match) {
    return null;
  }
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return toKey(date) === key ? date : null;
};

export const getWeekdayDateKeys = ({ weekdays, fromKey, untilKey }) => {
  const from = parseKey(fromKey);
  const until = parseKey(untilKey);
  const wanted = new Set(Array.isArray(weekdays) ? weekdays : []);
  if (!from || !until || until < from || wanted.size === 0) {
    return [];
  }
  const keys = [];
  for (let time = from.getTime(), count = 0; time <= until.getTime() && count < MAX_WEEKDAY_RANGE_DAYS; time += DAY_MS, count++) {
    const day = new Date(time);
    if (wanted.has((day.getUTCDay() + 6) % 7)) {
      keys.push(toKey(day));
    }
  }
  return keys;
};

export const getMonthMatrix = (cursor) => {
  // returns 6x7 matrix (weeks x days) of Date objects (UTC)
  const first = startOfMonthUTC(cursor);
  const firstDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
  const startWeekDay = (firstDay.getUTCDay() + 6) % 7; // make Monday first
  const start = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1 - startWeekDay));

  const matrix = [];
  for (let w = 0; w < 6; w++) {
    const row = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start);
      date.setUTCDate(start.getUTCDate() + (w * 7 + d));
      row.push(date);
    }
    matrix.push(row);
  }
  return matrix;
};

// The row of a month matrix (see getMonthMatrix) that holds the given day.
export const getWeekRow = (matrix, day) => {
  const key = toKey(day);
  return matrix.find((row) => row.some((date) => toKey(date) === key)) || [];
};

// The week view opens on today's week when the calendar shows this month, otherwise on the week of the shown day.
export const resolveWeekFocus = (cursor, now = new Date()) =>
  isSameMonthUTC(cursor, now) ? startOfDayUTC(now) : cursor;

export const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const monthNames = [
  "January","February","March","April","May","June",
  "July","August","September","October","November","December"
];

export const formatYearMonth = (d) =>
  `${monthNames[d.getUTCMonth()]} ${d.getUTCFullYear()}`;

export const formatWeekRange = (week) => {
  if (!week.length) {
    return "";
  }
  const shortDate = (d) => `${monthNames[d.getUTCMonth()].slice(0, 3)} ${d.getUTCDate()}`;
  const first = week[0];
  const last = week[week.length - 1];
  if (first.getUTCFullYear() !== last.getUTCFullYear()) {
    return `${shortDate(first)}, ${first.getUTCFullYear()} - ${shortDate(last)}, ${last.getUTCFullYear()}`;
  }
  return `${shortDate(first)} - ${shortDate(last)}, ${last.getUTCFullYear()}`;
};
