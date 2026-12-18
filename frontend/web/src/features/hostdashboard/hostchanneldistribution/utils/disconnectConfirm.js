import { PLATFORMS } from "./distributionStates";
import { ENGLISH_TEXTS, fillIn } from "./distributionTexts";

const AIRBNB = "Airbnb";

const upcomingBookingsLine = (t, count, name) => {
  if (!Number.isInteger(count) || count <= 0) return null;
  return fillIn(count === 1 ? t.upcomingOne : t.upcomingMany, { count, platform: name });
};

// Airbnb is not closed for new bookings when it is disconnected: the listing reopens with Airbnb's own
// prices and calendar. So the host has to confirm it is snoozed or unlisted first, or it can be double booked.
const airbnbLines = (t, upcoming) => [
  `${t.airbnbDisconnected} ${t.existingBookings}`,
  t.airbnbWarning,
  upcoming,
  fillIn(t.turnOnAgain, { platform: AIRBNB }),
];

// Where the host reopens their dates; a platform without a place of its own gets "on {platform}".
const reopenPlaceOf = (t, otaCode, name) =>
  Object.hasOwn(t.reopenPlaces, otaCode) ? t.reopenPlaces[otaCode] : fillIn(t.reopenDefault, { platform: name });

const closedLines = (t, name, otaCode, upcoming) => [
  `${fillIn(t.closed, { platform: name })} ${t.existingBookings}`,
  upcoming,
  fillIn(t.reopen, { platform: name, place: reopenPlaceOf(t, otaCode, name) }),
  fillIn(t.turnOnAgain, { platform: name }),
];

const NEEDS_ATTENTION = "NEEDS_ATTENTION";
const DISCONNECTED_OUTSIDE_DOMITS = "DISCONNECTED_OUTSIDE_DOMITS";

const isSwitchedOffOutside = (label, attentionReason) =>
  label === NEEDS_ATTENTION && attentionReason === DISCONNECTED_OUTSIDE_DOMITS;

const describeOutsideConfirm = (t, name) => ({
  title: fillIn(t.outsideTitle, { platform: name }),
  lines: [fillIn(t.outsideLine, { platform: name })],
  requiredCheckbox: null,
  confirmLabel: t.outsideConfirm,
});

// requiredCheckbox is the label of a box the host must tick before the confirm button works, or null.
export function describeDisconnectConfirm(
  { otaCode, upcomingBookingCount, label, attentionReason },
  texts = ENGLISH_TEXTS
) {
  const t = texts.disconnect;
  const name = PLATFORMS.find((platform) => platform.otaCode === otaCode)?.name ?? otaCode;
  if (isSwitchedOffOutside(label, attentionReason)) return describeOutsideConfirm(t, name);

  const upcoming = upcomingBookingsLine(t, upcomingBookingCount, name);
  const isAirbnb = otaCode === AIRBNB;
  const lines = isAirbnb ? airbnbLines(t, upcoming) : closedLines(t, name, otaCode, upcoming);

  return {
    title: fillIn(t.title, { platform: name }),
    lines: lines.filter(Boolean),
    requiredCheckbox: isAirbnb ? t.airbnbCheckbox : null,
    confirmLabel: t.confirm,
  };
}
