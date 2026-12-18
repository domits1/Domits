import { ENGLISH_TEXTS } from "./distributionTexts";

// The two Domits cards that come first on the Distribution tab (#4322). They have no switch: they say whether the
// listing is live, and link to the page that makes it live when it is not.

// The Domits OTA card reads the listing's readiness; "not published" is the one gap that keeps it off domits.com.
const NOT_PUBLISHED = "NOT_PUBLISHED";

// What the website check of the Direct Bookings card found.
export const WEBSITE_CHECK = {
  CHECKING: "CHECKING",
  LIVE: "LIVE",
  NOT_LIVE: "NOT_LIVE",
  FAILED: "FAILED",
};

const card = ({ label, tone, description = null, note = null, link = null }) => ({
  label,
  tone,
  description,
  note,
  link,
});

export function describeDomitsOtaCard(listing, texts = ENGLISH_TEXTS) {
  const t = texts.domits;
  const published = !(listing.distribution?.missing ?? []).includes(NOT_PUBLISHED);
  if (published) return card({ label: t.live, tone: "success", description: t.otaLive });
  return card({
    label: t.notLive,
    tone: "neutral",
    description: t.otaNotLive,
    link: { text: t.otaLink, href: "/hostdashboard/listings" },
  });
}

const directBookingsCards = (t) => ({
  [WEBSITE_CHECK.LIVE]: card({ label: t.live, tone: "success", description: t.directLive }),
  [WEBSITE_CHECK.NOT_LIVE]: card({
    label: t.notLive,
    tone: "neutral",
    description: t.directNotLive,
    link: { text: t.directLink, href: "/hostdashboard/website" },
  }),
  [WEBSITE_CHECK.CHECKING]: card({ label: t.checking, tone: "pending" }),
  // Never "Not live" when Domits could not check: the website may well be live.
  [WEBSITE_CHECK.FAILED]: card({ label: t.unknown, tone: "neutral", note: t.directFailed }),
});

export function describeDirectBookingsCard(websiteCheck, texts = ENGLISH_TEXTS) {
  const cards = directBookingsCards(texts.domits);
  return Object.hasOwn(cards, websiteCheck) ? cards[websiteCheck] : cards[WEBSITE_CHECK.FAILED];
}
