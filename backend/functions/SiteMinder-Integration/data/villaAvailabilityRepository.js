import { ChannexBookingAvailabilityRepository } from "../.shared/channelManagement/channexBookingAvailabilityBridge.js";
import {
  getPropertyAvailabilityWindows,
  getPropertyCalendarOverrides,
} from "../.shared/channelManagement/utils/channexAriPayloadUtils.js";
import {
  addDaysToIsoDate,
  isoDateToCalendarInt,
  isoDateToUtcStartMs,
} from "../.shared/channelManagement/utils/channexAriDateUtils.js";

// Everything that decides whether a villa can be sold on these nights. The dates are sorted.
export class VillaAvailabilityRepository {
  constructor({
    readWindows = getPropertyAvailabilityWindows,
    readOverrides = getPropertyCalendarOverrides,
    bookings = new ChannexBookingAvailabilityRepository(),
  } = {}) {
    Object.assign(this, { readWindows, readOverrides, bookings });
  }

  async read(domitsPropertyId, dates) {
    const first = dates[0];
    const last = dates.at(-1);
    const [windows, overrides, bookings] = await Promise.all([
      this.readWindows(domitsPropertyId),
      this.readOverrides(domitsPropertyId, isoDateToCalendarInt(first), isoDateToCalendarInt(last)),
      this.bookings.listActiveBookingsOverlappingRange(
        domitsPropertyId,
        isoDateToUtcStartMs(first),
        isoDateToUtcStartMs(addDaysToIsoDate(last, 1))
      ),
    ]);
    return { windows, overrides, bookings };
  }
}

export default VillaAvailabilityRepository;
