const BOOKING_PLATFORMS = Object.freeze(["BOOKING_COM", "AIRBNB", "VRBO", "EXPEDIA"]);
const LOCKED_PLATFORMS = new Set(["DOMITS"]);
const PLATFORM_BY_SOURCE = new Map([
  ["bookingcom", "BOOKING_COM"],
  ["airbnb", "AIRBNB"],
  ["vrbo", "VRBO"],
  ["expedia", "EXPEDIA"],
]);

export const INBOX_PLATFORMS = Object.freeze(["DOMITS", "CHANNEX", ...BOOKING_PLATFORMS, "WHATSAPP"]);

export const isAlwaysShown = (platform) => LOCKED_PLATFORMS.has(platform);

export const bookingPlatformOf = (bookingSource) =>
  PLATFORM_BY_SOURCE.get(
    String(bookingSource || "")
      .toLowerCase()
      .replaceAll(/[^a-z0-9]/g, "")
  ) || null;

export const findHiddenPlatforms = (saved) => {
  const choices = new Map(saved.map((row) => [row.platform, row.enabled]));
  const choiceFor = (platform) =>
    BOOKING_PLATFORMS.includes(platform) && !choices.has(platform) ? choices.get("CHANNEX") : choices.get(platform);
  return new Set(INBOX_PLATFORMS.filter((platform) => !isAlwaysShown(platform) && choiceFor(platform) === false));
};

export const isThreadHidden = (threadPlatform, bookingSource, hiddenPlatforms) => {
  if (threadPlatform !== "CHANNEX") return hiddenPlatforms.has(threadPlatform);
  const bookingPlatform = bookingPlatformOf(bookingSource);
  return bookingPlatform
    ? hiddenPlatforms.has(bookingPlatform)
    : BOOKING_PLATFORMS.every((platform) => hiddenPlatforms.has(platform));
};
