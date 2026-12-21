import { ENGLISH_TEXTS, fillIn } from "./distributionTexts";

// Pure rules for what the Distribution tab shows per listing and per OTA card (design note #3954,
// D3 and D7). No React and no requests, so every rule is table-tested.
//
// The backend sends a `label` per channel (Enes's contract). This file maps it
// to what the host sees and never recomputes it from anything else. The texts come from the language file
// (#4312); without a `texts` argument they are English.

// The platform tiles, in the order the page shows them (#4322).
// available: false shows the tile with "Not available yet" and a switch that cannot be turned on.
export const PLATFORMS = [
  { otaCode: "BookingCom", name: "Booking.com" },
  { otaCode: "Airbnb", name: "Airbnb" },
  { otaCode: "Vrbo", name: "Vrbo" },
  { otaCode: "Expedia", name: "Expedia" },
  { otaCode: "Agoda", name: "Agoda" },
  { otaCode: "TripCom", name: "Trip.com" },
  { otaCode: "HopperHomes", name: "Hopper Homes" },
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

const MISSING_ITEM_PAGES = {
  NOT_PUBLISHED: LISTINGS_PAGE,
  MISSING_ADDRESS: EDITOR,
  MISSING_GUESTS: EDITOR,
  MISSING_PRICE: EDITOR,
};

// Keyed by the channel's label. A switch that is on means "connected or being connected".
// DISCONNECTING reads as off and locked: the host just asked for it, and a second click must not
// start another disconnect. UNKNOWN is Channex not answering: the channel exists, so the switch is
// on, but locked, because nothing can be said about it until a Refresh gets an answer.
const CHANNEL_STATES = {
  SYNCING: { tone: "pending", switchOn: true, switchDisabled: false },
  LIVE: { tone: "success", switchOn: true, switchDisabled: false },
  DISCONNECTING: { tone: "pending", switchOn: false, switchDisabled: true },
  DISCONNECTED: { tone: "neutral", switchOn: false, switchDisabled: false },
  NEEDS_ATTENTION: { tone: "error", switchOn: true, switchDisabled: false },
  UNKNOWN: { tone: "neutral", switchOn: true, switchDisabled: true },
};
const NOT_CONNECTED = { tone: "neutral", switchOn: false, switchDisabled: false };
const TURNING_OFF = { tone: "pending", switchOn: false, switchDisabled: true };
const NOT_AVAILABLE = { tone: "neutral", switchOn: false, switchDisabled: true };

// The sentence under the platform name on the tile. NEEDS_ATTENTION, DISCONNECTING and UNKNOWN are
// left out on purpose: their note already says what is going on, and a second sentence would repeat it.
const STATES_WITH_DESCRIPTION = ["LIVE", "SYNCING", "DISCONNECTED"];

const KNOWN_ATTENTION_REASONS = ["DISCONNECTED_OUTSIDE_DOMITS", "DISCONNECT_FAILED"];

export function describeListingView(listing) {
  if (listing.distribution?.missing?.length) return LISTING_VIEW.NOT_READY;
  if (listing.distribution?.status === DISTRIBUTION_STATUS.PROVISIONING) return LISTING_VIEW.SETTING_UP;
  return LISTING_VIEW.CARDS;
}

export function describeMissingItems(missingCodes = [], propertyId = "", texts = ENGLISH_TEXTS) {
  const editorPath = `/hostdashboard/property?ID=${encodeURIComponent(propertyId)}`;
  const linkOf = (code, page) => ({ text: texts.missing[code], href: page === EDITOR ? editorPath : page });
  const known = missingCodes.filter((code) => Object.hasOwn(MISSING_ITEM_PAGES, code));
  if (known.length === 0) return [linkOf("generic", EDITOR)];
  return known.map((code) => linkOf(code, MISSING_ITEM_PAGES[code]));
}

const describeAttentionNote = (notes, platformName, attentionReason) => {
  const note = KNOWN_ATTENTION_REASONS.includes(attentionReason) ? notes[attentionReason] : notes.attentionGeneric;
  return fillIn(note, { platform: platformName });
};

// Airbnb does not stay closed after a disconnect: the listing reopens with Airbnb's own prices and
// calendar (see the Airbnb turn-off confirm), so "closing your dates" would be untrue there.
const describeTurningOff = (descriptions, otaCode, platformName) =>
  otaCode === "Airbnb" ? descriptions.turningOffAirbnb : fillIn(descriptions.turningOff, { platform: platformName });

export function describePlatformCard(listing, otaCode, { turningOff = false } = {}, texts = ENGLISH_TEXTS) {
  const { labels, descriptions, notes } = texts.card;
  const platform = PLATFORMS.find((candidate) => candidate.otaCode === otaCode);
  if (platform?.available === false) {
    return { ...NOT_AVAILABLE, label: labels.NOT_AVAILABLE, note: null, description: null };
  }

  const platformName = platform?.name ?? otaCode;

  if (turningOff) {
    const description = describeTurningOff(descriptions, otaCode, platformName);
    return { ...TURNING_OFF, label: labels.TURNING_OFF, note: null, description };
  }

  const channel = listing.channels?.find((candidate) => candidate.otaCode === otaCode);
  if (!channel) {
    // What the switch does. "Your listing must already exist on …" is said once, in the connect popup.
    const description = fillIn(descriptions.notConnected, { platform: platformName });
    return { ...NOT_CONNECTED, label: labels.NOT_CONNECTED, note: null, description };
  }

  // hasOwn: a label such as "constructor" must not find a function on the prototype.
  // A label outside the list reads like UNKNOWN: neutral and locked, never Live.
  const key = Object.hasOwn(CHANNEL_STATES, channel.label) ? channel.label : "UNKNOWN";
  const state = { ...CHANNEL_STATES[key], label: labels[key] };
  const description = STATES_WITH_DESCRIPTION.includes(key) ? descriptions[key] : null;
  if (key === "NEEDS_ATTENTION") {
    return { ...state, note: describeAttentionNote(notes, platformName, channel.attentionReason), description };
  }
  // No duration: how long Channex takes is not ours to promise.
  if (key === "DISCONNECTING") return { ...state, note: notes.disconnecting, description };
  if (key === "UNKNOWN") return { ...state, note: notes.unknown, description };
  // PlatformCardsSection keeps a switch that is on locked without an id, so say why instead of leaving it silent.
  const unidentified = state.switchOn && !channel.channexChannelId;
  return { ...state, note: unidentified ? notes.unidentified : null, description };
}
