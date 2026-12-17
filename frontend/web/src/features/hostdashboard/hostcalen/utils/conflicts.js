const DAY_MS = 24 * 60 * 60 * 1000;

const keyToTime = (key) => Date.parse(`${key}T00:00:00Z`);

export const getCalendarConflicts = ({ bookedDateKeys, externalBlockedDates, todayKey }) => {
  const blocked = externalBlockedDates instanceof Set ? externalBlockedDates : new Set(externalBlockedDates || []);
  const keys = Array.from(new Set(Array.isArray(bookedDateKeys) ? bookedDateKeys : []))
    .filter((key) => blocked.has(key) && key >= todayKey)
    .sort((a, b) => a.localeCompare(b));

  const ranges = [];
  keys.forEach((key) => {
    const last = ranges[ranges.length - 1];
    if (last && keyToTime(key) - keyToTime(last.toKey) === DAY_MS) {
      last.toKey = key;
      last.nights += 1;
      return;
    }
    ranges.push({ fromKey: key, toKey: key, nights: 1 });
  });
  return ranges;
};
