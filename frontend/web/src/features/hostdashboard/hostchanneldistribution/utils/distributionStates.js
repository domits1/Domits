// Pure rules for what the Distribution tab shows per listing and per OTA card (design note #3954,
// D3 and D7). No React and no requests, so every rule is table-tested.
//
// The backend sends a `label` per channel (Enes's contract). This file maps it
// to what the host sees and never recomputes it from anything else.

export const PLATFORMS = [
  { otaCode: "BookingCom", name: "Booking.com" },
  { otaCode: "Airbnb", name: "Airbnb" },
  { otaCode: "Vrbo", name: "Vrbo", note: "Existing Vrbo bookings are not imported; only new bookings come in." },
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

const MISSING_ITEM_SENTENCES = {
  NOT_PUBLISHED: "Publish your listing first",
  MISSING_ADDRESS: "Add the address",
  MISSING_GUESTS: "Add the maximum number of guests",
  MISSING_PRICE: "Add a price",
};

const GENERIC_MISSING_SENTENCE = "Complete your listing first";

const NOT_CONNECTED = { label: "Not connected", tone: "neutral", switchOn: false, switchDisabled: false };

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

// Domits cannot close dates on a site it is no longer connected to, so the host has to.
const describeDisconnectedNote = (platformName) =>
  `If you switched this off outside Domits, close your dates on ${platformName} yourself.`;

export function describeListingView(listing) {
  if (listing.distribution?.missing?.length) return LISTING_VIEW.NOT_READY;
  if (listing.distribution?.status === DISTRIBUTION_STATUS.PROVISIONING) return LISTING_VIEW.SETTING_UP;
  return LISTING_VIEW.CARDS;
}

export function describeMissingItems(missingCodes = []) {
  const sentences = missingCodes.map((code) => MISSING_ITEM_SENTENCES[code]).filter(Boolean);
  return sentences.length > 0 ? sentences : [GENERIC_MISSING_SENTENCE];
}

const describeGenericAttentionNote = (platformName) => `Something needs your attention on ${platformName}.`;

// A Map, not an object: a reason such as "constructor", or an array that coerces to a key, must not match.
const ATTENTION_NOTES = new Map([
  [
    "DISCONNECTED_OUTSIDE_DOMITS",
    (platformName) => `You switched this off on ${platformName}. Close your dates on ${platformName} yourself.`,
  ],
  ["DISCONNECT_FAILED", () => "Turning this off didn't work. Try again, or contact support if it keeps failing."],
]);

const describeAttentionNote = (platformName, attentionReason) =>
  (ATTENTION_NOTES.get(attentionReason) ?? describeGenericAttentionNote)(platformName);

export function describePlatformCard(listing, otaCode, { turningOff = false } = {}) {
  const platformName = PLATFORMS.find((platform) => platform.otaCode === otaCode)?.name ?? otaCode;

  if (turningOff) return { ...TURNING_OFF, note: null };

  const channel = listing.channels?.find((candidate) => candidate.otaCode === otaCode);
  if (!channel) return { ...NOT_CONNECTED, note: null };

  // hasOwn: a label such as "constructor" must not find a function on the prototype.
  const state = Object.hasOwn(CHANNEL_STATES, channel.label) ? CHANNEL_STATES[channel.label] : UNKNOWN_CHANNEL_STATE;
  if (state === CHANNEL_STATES.NEEDS_ATTENTION)
    return { ...state, note: describeAttentionNote(platformName, channel.attentionReason) };
  if (state === CHANNEL_STATES.DISCONNECTING) return { ...state, note: DISCONNECTING_HINT };
  if (state === CHANNEL_STATES.DISCONNECTED) return { ...state, note: describeDisconnectedNote(platformName) };
  if (state === CHANNEL_STATES.UNKNOWN) return { ...state, note: UNKNOWN_NOTE };
  return { ...state, note: null };
}
