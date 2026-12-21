import { ENGLISH_TEXTS, fillIn } from "./distributionTexts";

// What the host confirms before Channex opens, per OTA (design note #3954). These are the
// prerequisites the connect screen cannot check for them: a missing one fails inside the OTA's own
// login, where the host cannot tell why. One fact per line, so each can get its own "How do I do
// this?" guide. How to disconnect is not a line here: the Channex screen itself says it under the frame.
// The lines live in the language file (#4312). Booking.com: the connectivity provider choice is tracked in #3950;
// the issue number stays out of the text, because the host reads these lines. The #4322 platform lines name
// Channex, because the host picks it by that name on the platform.

// Channex cannot import existing Vrbo, Agoda and Hopper Homes bookings, so those dates look free in Domits and
// could be sold on the other platforms. Shown once, where the host decides to connect, instead of on the card for good.
const PLATFORMS_WITHOUT_BOOKING_IMPORT = { Vrbo: "Vrbo", Agoda: "Agoda", HopperHomes: "Hopper Homes" };

export function describeConnectNote(otaCode, texts = ENGLISH_TEXTS) {
  if (!Object.hasOwn(PLATFORMS_WITHOUT_BOOKING_IMPORT, otaCode)) return null;
  const blockDates = fillIn(texts.connect.blockExistingBookings, { platform: PLATFORMS_WITHOUT_BOOKING_IMPORT[otaCode] });
  // Hopper Homes only works in US dollars.
  return otaCode === "HopperHomes" ? `${texts.connect.usDollars} ${blockDates}` : blockDates;
}

export function describeConnectChecklist(otaCode, texts = ENGLISH_TEXTS) {
  const lines = texts.connect.checklist;
  return Object.hasOwn(lines, otaCode) ? lines[otaCode] : [];
}
