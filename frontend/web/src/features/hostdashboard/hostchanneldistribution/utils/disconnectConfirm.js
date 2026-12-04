import { PLATFORMS } from "./distributionStates";

const REOPEN_PLACE = {
  BookingCom: "in the Booking.com extranet",
  Vrbo: "in your Vrbo calendar",
};

const AIRBNB = "Airbnb";
const AIRBNB_CHECKBOX_LABEL = "I have snoozed or unlisted this listing on Airbnb.";

const upcomingBookingsLine = (count, name) => {
  if (!Number.isInteger(count) || count <= 0) return null;
  const noun = count === 1 ? "booking" : "bookings";
  return `You have ${count} upcoming ${noun} from ${name}.`;
};

const EXISTING_BOOKINGS = "Existing bookings stay valid, but changes to them will not reach Domits.";

// Airbnb is not closed for new bookings when it is disconnected: the listing reopens with Airbnb's own
// prices and calendar. So the host has to confirm it is snoozed or unlisted first, or it can be double booked.
const airbnbLines = (upcoming) => [
  `Airbnb will be disconnected. ${EXISTING_BOOKINGS}`,
  "Your listing will reopen on Airbnb with Airbnb's own prices and calendar. Snooze or unlist it on Airbnb first, or you may get double bookings.",
  upcoming,
  "You can turn Airbnb on again later.",
];

const closedLines = (name, otaCode, upcoming) => [
  `${name} will be disconnected. Your listing there will be closed for new bookings. ${EXISTING_BOOKINGS}`,
  upcoming,
  `To keep selling on ${name} yourself, reopen your dates ${REOPEN_PLACE[otaCode] ?? `on ${name}`}.`,
  `You can turn ${name} on again later.`,
];

// requiredCheckbox is the label of a box the host must tick before Turn off works, or null.
export function describeDisconnectConfirm({ otaCode, upcomingBookingCount }) {
  const name = PLATFORMS.find((platform) => platform.otaCode === otaCode)?.name ?? otaCode;
  const upcoming = upcomingBookingsLine(upcomingBookingCount, name);
  const isAirbnb = otaCode === AIRBNB;
  const lines = isAirbnb ? airbnbLines(upcoming) : closedLines(name, otaCode, upcoming);

  return {
    title: `Turn off ${name}?`,
    lines: lines.filter(Boolean),
    requiredCheckbox: isAirbnb ? AIRBNB_CHECKBOX_LABEL : null,
  };
}
