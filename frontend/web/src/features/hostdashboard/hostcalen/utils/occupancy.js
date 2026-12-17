import { addMonthsUTC, monthNames, startOfMonthUTC } from "./date";

export const OCCUPANCY_MONTHS = 6;

const monthKey = (date) => `${date.getUTCFullYear()}-${`${date.getUTCMonth() + 1}`.padStart(2, "0")}`;

const daysInMonth = (date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();

export const getMonthlyOccupancy = ({ bookedDateKeys, fromDate, months = OCCUPANCY_MONTHS }) => {
  const bookedByMonth = {};
  new Set(Array.isArray(bookedDateKeys) ? bookedDateKeys : []).forEach((key) => {
    const month = String(key).slice(0, 7);
    bookedByMonth[month] = (bookedByMonth[month] || 0) + 1;
  });

  const first = startOfMonthUTC(fromDate);
  return Array.from({ length: months }, (_, index) => {
    const month = addMonthsUTC(first, index);
    const totalNights = daysInMonth(month);
    const bookedNights = Math.min(bookedByMonth[monthKey(month)] || 0, totalNights);
    return {
      key: monthKey(month),
      label: `${monthNames[month.getUTCMonth()].slice(0, 3)} ${month.getUTCFullYear()}`,
      bookedNights,
      totalNights,
      percent: Math.round((bookedNights / totalNights) * 100),
    };
  });
};
