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
};

// Channex cannot import existing Vrbo bookings, so those dates look free in Domits and could be sold on the
// other OTAs. Shown once, where the host decides to connect, instead of on the card for good.
const CONNECT_NOTES = {
  Vrbo: "Existing Vrbo bookings are not copied to Domits. Block those dates in your Domits calendar before you connect.",
};

export function describeConnectNote(otaCode) {
  return CONNECT_NOTES[otaCode] ?? null;
}

export function describeConnectChecklist(otaCode) {
  return OTA_PREREQUISITES[otaCode] ?? [];
}
