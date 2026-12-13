import { countActiveBookingsByNight } from "../.shared/channelManagement/channexBookingAvailabilityBridge.js";
import { buildCalendarOverrideMap } from "../.shared/channelManagement/utils/channexAriPayloadUtils.js";
import {
  addDaysToIsoDate,
  buildCalendarDateRange,
  calendarIntToIsoDate,
  isoDateToCalendarInt,
} from "../.shared/channelManagement/utils/channexAriDateUtils.js";
import {
  buildBookingAwareAvailability,
  getEffectiveAvailability,
  normalizeAvailabilityWindows,
} from "../.shared/channelManagement/utils/domitsNightAvailability.js";

const UNITS_PER_VILLA = 1;

export const datesOfRows = (rows, today) => {
  const dates = rows.flatMap(({ dateFrom, dateTo }) =>
    buildCalendarDateRange(calendarIntToIsoDate(dateFrom), calendarIntToIsoDate(dateTo))
  );
  return [...new Set(dates)].filter((date) => date >= today).sort((left, right) => left.localeCompare(right));
};

export const villaNights = ({ dates, windows, overrides, bookings }) => {
  const openWindows = normalizeAvailabilityWindows(windows);
  const overrideByDate = buildCalendarOverrideMap(overrides);
  const bookingsByNight = countActiveBookingsByNight(bookings, dates);

  return dates.map((date) => {
    const calendarDate = isoDateToCalendarInt(date);
    const isAvailableFromWindows = openWindows.some(
      (window) => calendarDate >= window.availableStartDate && calendarDate <= window.availableEndDate
    );
    const override = overrideByDate.get(date);
    const { availability } = buildBookingAwareAvailability({
      baseAvailability: getEffectiveAvailability({ override, isAvailableFromWindows }),
      activeBookingCount: bookingsByNight[date],
      sellableUnitCount: UNITS_PER_VILLA,
    });
    return { date, isOpen: availability && !override?.stopSell };
  });
};

export const toAvailabilityItems = (roomTypeCode, nights) => {
  const items = [];
  for (const { date, isOpen } of nights) {
    const bookingLimit = isOpen ? UNITS_PER_VILLA : 0;
    const last = items.at(-1);
    if (last?.bookingLimit === bookingLimit && addDaysToIsoDate(last.end, 1) === date) {
      last.end = date;
    } else {
      items.push({ roomTypeCode, start: date, end: date, bookingLimit });
    }
  }
  return items;
};
