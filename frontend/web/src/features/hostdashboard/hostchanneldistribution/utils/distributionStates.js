// Pure rules for what the Distribution tab shows per listing and per OTA card (design note #3954,
// D3 and D7). No React and no requests, so every rule is table-tested.
//
// The backend sends a `label` per channel (Enes's contract). This file maps it
// to what the host sees and never recomputes it from anything else.

// The platform tiles, in the order the page shows them (#4322).
// available: false shows the tile with "Not available yet" and a switch that cannot be turned on. Hopper Homes is not
// offered in the Channex connect screen (checked 17 Dec), so it cannot be connected yet; its checklist and guide stay ready.
export const PLATFORMS = [
  { otaCode: "BookingCom", name: "Booking.com" },
  { otaCode: "Airbnb", name: "Airbnb" },
  { otaCode: "Vrbo", name: "Vrbo" },
  { otaCode: "Expedia", name: "Expedia" },
  { otaCode: "Agoda", name: "Agoda" },
  { otaCode: "TripCom", name: "Trip.com" },
  { otaCode: "HopperHomes", name: "Hopper Homes", available: false },
  { otaCode: "GoogleVacationRentals", name: "Google Vacation Rentals", available: false },
];

export const LISTING_VIEW = {
  NOT_READY: "NOT_READY",
  SETTING_UP: "SETTING_UP",
  CARDS: "CARDS",
};

export const DISTRIBUTION_STATUS = {
  NOT_ENABLED: "NOT_ENABLED",
  PROVISIONING: "PROVISIONING",
  READY: "READY",
};

// Publishing lives on the Listings page (its action checks Stripe first); the rest is fixed in
// the listing's own editor.
const LISTINGS_PAGE = "/hostdashboard/listings";
const EDITOR = "editor";

const MISSING_ITEMS = {
  NOT_PUBLISHED: { text: "Publish your listing first", page: LISTINGS_PAGE },
  MISSING_ADDRESS: { text: "Add the address", page: EDITOR },
  MISSING_GUESTS: { text: "Add the maximum number of guests", page: EDITOR },
  MISSING_PRICE: { text: "Add a price", page: EDITOR },
};

const GENERIC_MISSING_ITEM = { text: "Complete your listing first", page: EDITOR };

const NOT_CONNECTED = { label: "Not connected", tone: "neutral", switchOn: false, switchDisabled: false };
const NOT_AVAILABLE = {
  label: "Not available yet",
  tone: "neutral",
  switchOn: false,
  switchDisabled: true,
  note: null,
  description: null,
};

// Keyed by the channel's label. A switch that is on means "connected or being connected".
// DISCONNECTING reads as off and locked: the host just asked for it, and a second click must not
// start another disconnect. UNKNOWN is Channex not answering: the channel exists, so the switch is
// on, but locked, because nothing can be said about it until a Refresh gets an answer.
const CHANNEL_STATES = {
  SYNCING: { label: "Syncing…", tone: "pending", switchOn: true, switchDisabled: false },
  LIVE: { label: "Live", tone: "success", switchOn: true, switchDisabled: false },
  DISCONNECTING: { label: "Disconnecting…", tone: "pending", switchOn: false, switchDisabled: true },
  DISCONNECTED: { label: "Disconnected", tone: "neutral", switchOn: false, switchDisabled: false },
  NEEDS_ATTENTION: { label: "Needs attention", tone: "error", switchOn: true, switchDisabled: false },
  UNKNOWN: { label: "Status unknown", tone: "neutral", switchOn: true, switchDisabled: true },
};

// A label outside the list reads like UNKNOWN: neutral and locked, never Live.
const UNKNOWN_CHANNEL_STATE = CHANNEL_STATES.UNKNOWN;
const UNKNOWN_NOTE = "We couldn't check this connection. Click Refresh to try again.";

const TURNING_OFF = { label: "Turning off…", tone: "pending", switchOn: false, switchDisabled: true };

// No duration: how long Channex takes is not ours to promise.
const DISCONNECTING_HINT = "Click Refresh in a few minutes to see the result.";
const UNIDENTIFIED_NOTE = "We couldn't identify this connection. Click Refresh to try again.";

export function describeListingView(listing) {
  if (listing.distribution?.missing?.length) return LISTING_VIEW.NOT_READY;
  if (listing.distribution?.status === DISTRIBUTION_STATUS.PROVISIONING) return LISTING_VIEW.SETTING_UP;
  return LISTING_VIEW.CARDS;
}

export function describeMissingItems(missingCodes = [], propertyId = "") {
  const editorPath = `/hostdashboard/property?ID=${encodeURIComponent(propertyId)}`;
  const toLink = ({ text, page }) => ({ text, href: page === EDITOR ? editorPath : page });
  const known = missingCodes.map((code) => MISSING_ITEMS[code]).filter(Boolean);
  return (known.length > 0 ? known : [GENERIC_MISSING_ITEM]).map(toLink);
}

const describeGenericAttentionNote = (platformName) => `Something needs your attention on ${platformName}.`;

const ATTENTION_NOTES = new Map([
  [
    "DISCONNECTED_OUTSIDE_DOMITS",
    (platformName) => `This was switched off outside Domits. Close your dates on ${platformName} yourself.`,
  ],
  ["DISCONNECT_FAILED", () => "Turning this off didn't work. Try again, or contact support if it keeps failing."],
]);

const describeAttentionNote = (platformName, attentionReason) =>
  (ATTENTION_NOTES.get(attentionReason) ?? describeGenericAttentionNote)(platformName);

// The sentence under the platform name on the tile. States with a note have none: the note already
// says what is going on, and a second sentence would repeat it.
const STATE_DESCRIPTIONS = new Map([
  [CHANNEL_STATES.LIVE, "Prices, availability and bookings are in sync."],
  [CHANNEL_STATES.SYNCING, "Sending your prices and availability. This can take a few minutes."],
  [CHANNEL_STATES.DISCONNECTED, "Turn the switch on to connect again."],
]);
// What the switch does. "Your listing must already exist on …" is said once, in the connect popup.
const describeNotConnected = (platformName) =>
  `Turn on to sync prices, availability and bookings with ${platformName}.`;
// Airbnb does not stay closed after a disconnect: the listing reopens with Airbnb's own prices and
// calendar (see the Airbnb turn-off confirm), so "closing your dates" would be untrue there.
const AIRBNB_TURNING_OFF = "Turning off Airbnb. Your listing will reopen there with Airbnb's own prices and calendar.";
const describeTurningOff = (otaCode, platformName) =>
  otaCode === "Airbnb" ? AIRBNB_TURNING_OFF : `Closing your dates on ${platformName} before disconnecting.`;

export function describePlatformCard(listing, otaCode, { turningOff = false } = {}) {
  const platform = PLATFORMS.find((candidate) => candidate.otaCode === otaCode);
  if (platform?.available === false) return NOT_AVAILABLE;

  const platformName = platform?.name ?? otaCode;

  if (turningOff) return { ...TURNING_OFF, note: null, description: describeTurningOff(otaCode, platformName) };

  const channel = listing.channels?.find((candidate) => candidate.otaCode === otaCode);
  if (!channel) return { ...NOT_CONNECTED, note: null, description: describeNotConnected(platformName) };

  // hasOwn: a label such as "constructor" must not find a function on the prototype.
  const state = Object.hasOwn(CHANNEL_STATES, channel.label) ? CHANNEL_STATES[channel.label] : UNKNOWN_CHANNEL_STATE;
  const description = STATE_DESCRIPTIONS.get(state) ?? null;
  if (state === CHANNEL_STATES.NEEDS_ATTENTION)
    return { ...state, note: describeAttentionNote(platformName, channel.attentionReason), description };
  if (state === CHANNEL_STATES.DISCONNECTING) return { ...state, note: DISCONNECTING_HINT, description };
  if (state === CHANNEL_STATES.UNKNOWN) return { ...state, note: UNKNOWN_NOTE, description };
  // PlatformCardsSection keeps a switch that is on locked without an id, so say why instead of leaving it silent.
  const unidentified = state.switchOn && !channel.channexChannelId;
  return { ...state, note: unidentified ? UNIDENTIFIED_NOTE : null, description };
}
