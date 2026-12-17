// URL of Channex's channel screen for one property (design note D1, #506; Channex docs "Channel IFrame").
// headless hides Channex's own navigation; channels limits the screen to the OTAs Domits supports (D6, #4322):
// Booking.com (BDC), Airbnb (ABB), Vrbo (VRB), Expedia (EXP), Agoda (AGO), Trip.com (CTP) and Hopper Homes (HPH).
// Google Vacation Rentals (GHA) is left out: its tile cannot be turned on yet.
const SUPPORTED_CHANNELS = "BDC,ABB,VRB,EXP,AGO,CTP,HPH";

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
