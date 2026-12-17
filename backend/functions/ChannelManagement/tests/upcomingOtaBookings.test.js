jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import Database from "../../.shared/integrations/ORM/index.js";
import { ChannexBookingAvailabilityRepository } from "../../.shared/channelManagement/channexBookingAvailabilityBridge.js";
import { bookingActivityByOta } from "../../.shared/channelManagement/utils/upcomingOtaBookings.js";

// Design note D5 (#506): the switch-off dialog says "You have N upcoming bookings from Booking.com". The Sync status
// card (#4294) adds when each platform last sent a booking. Imported OTA bookings carry Channex's ota_name in
// booking_source; Booking.com is stored as "BookingCom" (checked 2 Dec).
describe("bookingActivityByOta", () => {
  test("adds the counts per platform and keeps the newest booking date", () => {
    expect(
      bookingActivityByOta([
        { bookingSource: "BookingCom", upcomingCount: 2, lastReceivedAt: 3000 },
        { bookingSource: "Booking.com", upcomingCount: 1, lastReceivedAt: 5000 },
        { bookingSource: "Airbnb", upcomingCount: 3, lastReceivedAt: 1000 },
        { bookingSource: "HomeAway", upcomingCount: 1, lastReceivedAt: 4000 },
        { bookingSource: "vrbo", upcomingCount: 0, lastReceivedAt: 2000 },
      ])
    ).toEqual({
      BookingCom: { upcomingCount: 3, lastReceivedAt: 5000 },
      Airbnb: { upcomingCount: 3, lastReceivedAt: 1000 },
      Vrbo: { upcomingCount: 1, lastReceivedAt: 4000 },
    });
  });

  // #4322: the ota_name of these platforms is not listed in the Channex docs, so the likely spellings are matched.
  test.each([
    ["Expedia", "Expedia"],
    ["Agoda", "Agoda"],
    ["Ctrip", "TripCom"],
    ["Trip.com", "TripCom"],
    ["HopperHomes", "HopperHomes"],
    ["Hopper Homes", "HopperHomes"],
    ["Hopper", "HopperHomes"],
  ])("counts a booking from %p for the platform %p", (bookingSource, otaCode) => {
    expect(bookingActivityByOta([{ bookingSource, upcomingCount: 1, lastReceivedAt: 1000 }])).toEqual({
      [otaCode]: { upcomingCount: 1, lastReceivedAt: 1000 },
    });
  });

  test("ignores sources that are no platform", () => {
    expect(
      bookingActivityByOta([
        { bookingSource: "DIRECT", upcomingCount: 10, lastReceivedAt: 1000 },
        { bookingSource: "Offline", upcomingCount: 2, lastReceivedAt: 1000 },
        { bookingSource: "STANDALONE_SITE", upcomingCount: 1, lastReceivedAt: 1000 },
      ])
    ).toEqual({});
  });
});

describe("ChannexBookingAvailabilityRepository.listBookingActivityBySource", () => {
  test("reads the upcoming count and the newest booking per source in one query", async () => {
    const query = jest
      .fn()
      .mockResolvedValue([{ booking_source: "BookingCom", upcoming_count: "2", last_received_at: "1765800000000" }]);
    Database.getInstance.mockResolvedValue({ options: { schema: "main" }, query });

    const rows = await new ChannexBookingAvailabilityRepository().listBookingActivityBySource("listing-1", 5000);

    // Counts and dates can come back as text; the card reads numbers.
    expect(rows).toEqual([{ bookingSource: "BookingCom", upcomingCount: 2, lastReceivedAt: 1765800000000 }]);
    const [sql, params] = query.mock.calls[0];
    // The schema is "test" when CI sets TEST=true and the client's schema otherwise; the table is what counts here.
    expect(sql).toMatch(/FROM "\w+"\."booking"/);
    expect(sql).toMatch(/property_id = \$1/);
    // Ended or cancelled bookings still say when the platform last sent one, so they only drop out of the count.
    expect(sql).toMatch(/SUM\(CASE WHEN departuredate > \$2 AND LOWER\(status\) IN \(\$3, \$4\) THEN 1 ELSE 0 END\)/);
    expect(sql).toMatch(/MAX\(createdat\)/);
    expect(sql).not.toMatch(/WHERE[\s\S]*departuredate > \$2[\s\S]*GROUP BY/);
    expect(sql).toMatch(/booking_source IS NOT NULL/);
    expect(sql).toMatch(/GROUP BY booking_source/);
    expect(params).toEqual(["listing-1", 5000, "awaiting payment", "paid"]);
  });
});
