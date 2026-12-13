jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import Database from "../../.shared/integrations/ORM/index.js";
import { ChannexBookingAvailabilityRepository } from "../../.shared/channelManagement/channexBookingAvailabilityBridge.js";
import { upcomingBookingCountsByOta } from "../../.shared/channelManagement/utils/upcomingOtaBookings.js";

// Design note D5 (#506): the switch-off dialog says "You have N upcoming bookings from Booking.com". Imported OTA
// bookings carry Channex's ota_name in booking_source; Booking.com is stored as "BookingCom" (checked 2 Dec).
describe("upcomingBookingCountsByOta", () => {
  test("adds the counts per OTA and leaves out Domits' own and offline bookings", () => {
    expect(
      upcomingBookingCountsByOta([
        { bookingSource: "BookingCom", count: 2 },
        { bookingSource: "Booking.com", count: 1 },
        { bookingSource: "Airbnb", count: 3 },
        { bookingSource: "HomeAway", count: 1 },
        { bookingSource: "vrbo", count: 1 },
        { bookingSource: "DIRECT", count: 10 },
        { bookingSource: "Offline", count: 2 },
      ])
    ).toEqual({ BookingCom: 3, Airbnb: 3, Vrbo: 2 });
  });

  test("counts that come back as text are read as numbers", () => {
    expect(upcomingBookingCountsByOta([{ bookingSource: "BookingCom", count: "4" }])).toEqual({ BookingCom: 4 });
  });
});

describe("ChannexBookingAvailabilityRepository.countUpcomingBookingsBySource", () => {
  test("counts the listing's active bookings that have not ended yet, per source", async () => {
    const query = jest.fn().mockResolvedValue([{ booking_source: "BookingCom", count: "2" }]);
    Database.getInstance.mockResolvedValue({ options: { schema: "main" }, query });

    const rows = await new ChannexBookingAvailabilityRepository().countUpcomingBookingsBySource("listing-1", 5000);

    expect(rows).toEqual([{ bookingSource: "BookingCom", count: 2 }]);
    const [sql, params] = query.mock.calls[0];
    // The schema is "test" when CI sets TEST=true and the client's schema otherwise; the table is what counts here.
    expect(sql).toMatch(/FROM "\w+"\."booking"/);
    expect(sql).toMatch(/property_id = \$1/);
    expect(sql).toMatch(/departuredate > \$2/);
    expect(sql).toMatch(/LOWER\(status\) IN \(\$3, \$4\)/);
    expect(sql).toMatch(/GROUP BY booking_source/);
    expect(params).toEqual(["listing-1", 5000, "awaiting payment", "paid"]);
  });
});
