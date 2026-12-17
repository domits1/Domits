// URL of Channex's connect screen for one listing (design note D1, #506; Channex docs "Channel IFrame").
// headless hides Channex's own menu.

// The platforms the host can pick in that screen (#4322). Google Vacation Rentals is not here yet:
// its switch on the Distribution tab cannot be turned on.
const SUPPORTED_CHANNELS = [
  "BDC", // Booking.com
  "ABB", // Airbnb
  "VRB", // Vrbo
  "EXP", // Expedia
  "AGO", // Agoda
  "CTP", // Trip.com
  // Hopper Homes: the connect screen uses HOPH today; HPH is kept for when Channex fixes it (Channex support, 17 Dec)
  "HOPH",
  "HPH",
].join(",");

export const buildChannexIframeUrl = ({ baseUrl, token, channexPropertyId }) => {
  const url = new URL("/auth/exchange", baseUrl);
  url.searchParams.set("oauth_session_key", token);
  url.searchParams.set("app_mode", "headless");
  url.searchParams.set("redirect_to", "/channels");
  url.searchParams.set("property_id", channexPropertyId);
  url.searchParams.set("channels", SUPPORTED_CHANNELS);
  url.searchParams.set("lng", "en");
  return url.toString();
};
