// Imported OTA bookings carry Channex's ota_name in booking_source (#3483). Booking.com is stored as "BookingCom"
// (checked on the database, 2 Dec); Airbnb and Vrbo have no bookings yet, so their names are matched loosely.
// Domits' own sources (DIRECT, STANDALONE_SITE, Offline) belong to no OTA and are left out.
const OTA_CODE_BY_SOURCE = Object.freeze({
  bookingcom: "BookingCom",
  "booking.com": "BookingCom",
  airbnb: "Airbnb",
  vrbo: "Vrbo",
  homeaway: "Vrbo",
});

const otaCodeOfBookingSource = (bookingSource) =>
  OTA_CODE_BY_SOURCE[String(bookingSource ?? "").trim().toLowerCase()] ?? null;

// The upcoming bookings per OTA code, for the "You have N upcoming bookings" line of the switch-off (D5).
export const upcomingBookingCountsByOta = (rows) => {
  const counts = {};
  for (const { bookingSource, count } of rows) {
    const otaCode = otaCodeOfBookingSource(bookingSource);
    if (otaCode) counts[otaCode] = (counts[otaCode] ?? 0) + Number(count);
  }
  return counts;
};
