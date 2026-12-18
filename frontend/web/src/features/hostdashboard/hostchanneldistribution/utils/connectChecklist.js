// What the host confirms before Channex opens, per OTA (design note #3954). These are the
// prerequisites the connect screen cannot check for them: a missing one fails inside the OTA's own
// login, where the host cannot tell why. One fact per line, so each can get its own "How do I do
// this?" guide. How to disconnect is not a line here: the Channex screen itself says it under the frame.

// Booking.com: the connectivity provider choice is tracked in #3950. The issue number stays out of
// the text, because the host reads these lines.
const OTA_PREREQUISITES = {
  BookingCom: ["I selected Channex as connectivity provider in the Booking.com Extranet"],
  Airbnb: ["I am the owner of the Airbnb account, not a co-host", "No other channel manager is connected to this listing"],
  Vrbo: [
    "My Vrbo account is not linked to another property management system",
    "I removed all iCal links from this Vrbo listing",
  ],
  // #4322: these name Channex, because the host picks it by that name on the platform.
  Expedia: ["In Expedia Partner Central, I chose Channex for rates, availability and reservations"],
  Agoda: ["In Agoda YCS, I turned on channel manager mode and chose Channex"],
  TripCom: ["In Trip.com eBooking, I chose Channex in Connectivity Settings"],
  HopperHomes: [
    "I signed up for Hopper Homes and chose Channex as my software",
    "No other channel manager is connected to this listing",
  ],
};

// Channex cannot import existing Vrbo, Agoda and Hopper Homes bookings, so those dates look free in Domits and
// could be sold on the other platforms. Shown once, where the host decides to connect, instead of on the card for good.
const blockExistingBookings = (platformName) =>
  `Existing ${platformName} bookings are not copied to Domits. Block those dates in your Domits calendar before you connect.`;

const CONNECT_NOTES = {
  Vrbo: blockExistingBookings("Vrbo"),
  Agoda: blockExistingBookings("Agoda"),
  // Hopper Homes only works in US dollars.
  HopperHomes: `Hopper Homes shows prices in US dollars, so other currencies are converted. ${blockExistingBookings("Hopper Homes")}`,
};

export function describeConnectNote(otaCode) {
  return CONNECT_NOTES[otaCode] ?? null;
}

export function describeConnectChecklist(otaCode) {
  return OTA_PREREQUISITES[otaCode] ?? [];
}
