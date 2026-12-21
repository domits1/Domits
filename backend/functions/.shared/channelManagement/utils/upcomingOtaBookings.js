// Which platform a booking came from, read from its booking_source (#3483, #4322).
// Written in lower case, because the source is compared in lower case. Booking.com is stored as "BookingCom"
// (checked on the database, 2 Dec). Channex does not list the names of the other platforms, so every likely
// spelling is accepted. Domits' own sources (DIRECT, STANDALONE_SITE, Offline) are no platform and are left out.
const OTA_CODE_BY_SOURCE = Object.freeze({
  // Booking.com
  bookingcom: "BookingCom",
  "booking.com": "BookingCom",
  // Airbnb
  airbnb: "Airbnb",
  // Vrbo
  vrbo: "Vrbo",
  homeaway: "Vrbo",
  // Expedia
  expedia: "Expedia",
  // Agoda
  agoda: "Agoda",
  // Trip.com
  ctrip: "TripCom",
  "trip.com": "TripCom",
  // Hopper Homes: a plain "hopper" also counts, because Domits offers no other Hopper channel
  hopperhomes: "HopperHomes",
  "hopper homes": "HopperHomes",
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
