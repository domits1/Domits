// Imported OTA bookings carry Channex's ota_name in booking_source (#3483). Booking.com is stored as "BookingCom"
// (checked on the database, 2 Dec); the other platforms have no bookings yet and Channex does not list its ota_name
// values, so their names are matched loosely (#4322).
// Domits' own sources (DIRECT, STANDALONE_SITE, Offline) belong to no OTA and are left out.
const OTA_CODE_BY_SOURCE = Object.freeze({
  bookingcom: "BookingCom",
  "booking.com": "BookingCom",
  airbnb: "Airbnb",
  vrbo: "Vrbo",
  homeaway: "Vrbo",
  expedia: "Expedia",
  agoda: "Agoda",
  ctrip: "TripCom",
  "trip.com": "TripCom",
  hopperhomes: "HopperHomes",
  "hopper homes": "HopperHomes",
  // Domits offers no Hopper hotel channel, so a Hopper booking can only come from Hopper Homes.
  hopper: "HopperHomes",
});

const otaCodeOfBookingSource = (bookingSource) =>
  OTA_CODE_BY_SOURCE[String(bookingSource ?? "").trim().toLowerCase()] ?? null;

// Per OTA code: the upcoming bookings, for the switch-off dialog (D5), and the newest booking date, for the Sync status
// card (#4294). Several sources of one platform add their counts and keep the newest date.
export const bookingActivityByOta = (rows) => {
  const activity = {};
  for (const { bookingSource, upcomingCount, lastReceivedAt } of rows) {
    const otaCode = otaCodeOfBookingSource(bookingSource);
    if (!otaCode) continue;
    const seen = activity[otaCode] ?? { upcomingCount: 0, lastReceivedAt: null };
    activity[otaCode] = {
      upcomingCount: seen.upcomingCount + Number(upcomingCount),
      lastReceivedAt: Math.max(seen.lastReceivedAt ?? 0, lastReceivedAt ?? 0) || null,
    };
  }
  return activity;
};
