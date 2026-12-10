import { describe, expect, jest, test } from "@jest/globals";
import fc from "fast-check";

jest.mock("../../functions/.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { datesOfRows, toAvailabilityItems, villaNights } = require("../../functions/SiteMinder-Integration/util/villaAvailability.js");
const { countActiveBookingsByNight } = require("../../functions/.shared/channelManagement/channexBookingAvailabilityBridge.js");
const {
  buildAriPreviewCollections,
  buildCalendarOverrideMap,
  buildChannexRestrictionMapping,
  normalizeAvailabilityWindows,
} = require("../../functions/.shared/channelManagement/utils/channexAriPayloadUtils.js");

const ms = (isoDate) => Date.parse(`${isoDate}T00:00:00.000Z`);

const OPEN_WINDOW = { availableStartDate: 20270301, availableEndDate: 20270331 };
const booking = (arrival, departure, status = "Paid") => ({ arrivaldate: ms(arrival), departuredate: ms(departure), status });

const stopSellOn = (overrides, isoDate) => overrides.some(({ date, stopSell }) => date === Number(isoDate.replaceAll("-", "")) && stopSell === true);

const isOpen = (date, { windows = [OPEN_WINDOW], overrides = [], bookings = [] } = {}) =>
  villaNights({ dates: [date], windows, overrides, bookings })[0].isOpen;

describe("datesOfRows", () => {
  test("gives every night of the rows once, in order, and leaves the gaps between them out", () => {
    const rows = [
      { dateFrom: 20270310, dateTo: 20270311 },
      { dateFrom: 20270305, dateTo: 20270306 },
      { dateFrom: 20270306, dateTo: 20270307 },
    ];

    expect(datesOfRows(rows, "2027-03-01")).toEqual(["2027-03-05", "2027-03-06", "2027-03-07", "2027-03-10", "2027-03-11"]);
  });

  test("leaves out the nights that passed while the rows waited", () => {
    expect(datesOfRows([{ dateFrom: 20270305, dateTo: 20270307 }], "2027-03-07")).toEqual(["2027-03-07"]);
    expect(datesOfRows([{ dateFrom: 20270305, dateTo: 20270307 }], "2027-03-08")).toEqual([]);
  });
});

describe("villaNights", () => {
  test.each([
    ["is open inside an availability window", "2027-03-10", {}, true],
    ["is closed outside every availability window", "2027-04-01", {}, false],
    ["is closed when the host blocked it", "2027-03-10", { overrides: [{ date: 20270310, isAvailable: false }] }, false],
    ["is open when the host opened it outside a window", "2027-04-01", { overrides: [{ date: 20270401, isAvailable: true }] }, true],
    ["follows the window when the override only has a price", "2027-03-10", { overrides: [{ date: 20270310, isAvailable: null }] }, true],
    ["is closed when the host set a stop sell", "2027-03-10", { overrides: [{ date: 20270310, stopSell: true }] }, false],
    ["is closed by a stop sell, also when the host opened it", "2027-03-10", { overrides: [{ date: 20270310, isAvailable: true, stopSell: true }] }, false],
    ["follows the window when the stop sell is off", "2027-03-10", { overrides: [{ date: 20270310, stopSell: false }] }, true],
    ["is closed on a booked night", "2027-03-11", { bookings: [booking("2027-03-10", "2027-03-12")] }, false],
    ["is open on the checkout day", "2027-03-12", { bookings: [booking("2027-03-10", "2027-03-12")] }, true],
    ["is closed while a booking waits for its payment", "2027-03-10", { bookings: [booking("2027-03-10", "2027-03-12", "Awaiting Payment")] }, false],
    ["is open again after a cancellation", "2027-03-10", { bookings: [booking("2027-03-10", "2027-03-12", "Cancelled")] }, true],
    ["stays closed when the host opened a booked night", "2027-03-10", { overrides: [{ date: 20270310, isAvailable: true }], bookings: [booking("2027-03-10", "2027-03-12")] }, false],
  ])("a night %s", (_label, date, input, expected) => {
    expect(isOpen(date, input)).toBe(expected);
  });

  test("is what Channex gets for the same villa, where a stop sell, which Channex gets as a restriction, closes the night", () => {
    const dates = Array.from({ length: 12 }, (_, index) => `2027-03-${String(index + 1).padStart(2, "0")}`);
    const day = fc.integer({ min: 1, max: 12 });
    const dateInt = day.map((value) => 20270300 + value);
    const windows = fc.array(fc.record({ availableStartDate: dateInt, availableEndDate: dateInt }), { maxLength: 3 });
    const overrides = fc.uniqueArray(fc.record({ date: dateInt, isAvailable: fc.constantFrom(true, false, null), stopSell: fc.constantFrom(true, false, null) }), {
      selector: (override) => override.date,
      maxLength: 6,
    });
    const bookings = fc.array(
      fc.record({ start: day, nights: fc.integer({ min: 1, max: 4 }), status: fc.constantFrom("Paid", "Awaiting Payment", "Cancelled", "Declined") }),
      { maxLength: 4 }
    );

    fc.assert(
      fc.property(windows, overrides, bookings, (villaWindows, villaOverrides, stays) => {
        const villaBookings = stays.map(({ start, nights, status }) => ({
          arrivaldate: Date.UTC(2027, 2, start),
          departuredate: Date.UTC(2027, 2, start + nights),
          status,
        }));
        const channex = buildAriPreviewCollections({
          dates,
          overrideMap: buildCalendarOverrideMap(villaOverrides),
          restrictionMapping: buildChannexRestrictionMapping([]),
          normalizedAvailabilityWindows: normalizeAvailabilityWindows(villaWindows),
          pricing: null,
          readiness: { roomTypeMappings: [{ externalPropertyId: "p", externalRoomTypeId: "r" }], ratePlanMappings: [] },
          normalizedDomitsPropertyId: "villa-1",
          normalizedRestrictions: [],
          activeCountsByNight: countActiveBookingsByNight(villaBookings, dates),
        }).availabilityPreview.map(({ date, availability }) => ({ date, isOpen: availability && !stopSellOn(villaOverrides, date) }));

        expect(villaNights({ dates, windows: villaWindows, overrides: villaOverrides, bookings: villaBookings })).toEqual(channex);
      })
    );
  });
});

describe("toAvailabilityItems", () => {
  test("merges nights that follow each other with the same answer into one range, with 1 for open and 0 for closed", () => {
    const nights = [
      { date: "2027-02-27", isOpen: true },
      { date: "2027-02-28", isOpen: true },
      { date: "2027-03-01", isOpen: false },
      { date: "2027-03-02", isOpen: false },
      { date: "2027-03-03", isOpen: true },
    ];

    expect(toAvailabilityItems("VILLA-A", nights)).toEqual([
      { roomTypeCode: "VILLA-A", start: "2027-02-27", end: "2027-02-28", bookingLimit: 1 },
      { roomTypeCode: "VILLA-A", start: "2027-03-01", end: "2027-03-02", bookingLimit: 0 },
      { roomTypeCode: "VILLA-A", start: "2027-03-03", end: "2027-03-03", bookingLimit: 1 },
    ]);
  });

  test("starts a new range after a gap, so a night that did not change is never sent", () => {
    const nights = [
      { date: "2027-03-01", isOpen: false },
      { date: "2027-03-04", isOpen: false },
    ];

    expect(toAvailabilityItems("VILLA-A", nights)).toEqual([
      { roomTypeCode: "VILLA-A", start: "2027-03-01", end: "2027-03-01", bookingLimit: 0 },
      { roomTypeCode: "VILLA-A", start: "2027-03-04", end: "2027-03-04", bookingLimit: 0 },
    ]);
  });
});
