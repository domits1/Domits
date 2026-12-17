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

export function describeDomitsOtaCard(listing) {
  const published = !(listing.distribution?.missing ?? []).includes(NOT_PUBLISHED);
  if (published) {
    return card({ label: "Live", tone: "success", description: "Guests can book this listing on domits.com." });
  }
  return card({
    label: "Not live",
    tone: "neutral",
    description: "Publish your listing to make it bookable on domits.com.",
    link: { text: "Publish your listing", href: "/hostdashboard/listings" },
  });
}

const DIRECT_BOOKINGS_CARDS = {
  [WEBSITE_CHECK.LIVE]: card({
    label: "Live",
    tone: "success",
    description: "Guests can book this listing on your own website.",
  }),
  [WEBSITE_CHECK.NOT_LIVE]: card({
    label: "Not live",
    tone: "neutral",
    description: "Let guests book this listing on your own website.",
    link: { text: "Build your website", href: "/hostdashboard/website" },
  }),
  [WEBSITE_CHECK.CHECKING]: card({ label: "Checking…", tone: "pending" }),
  // Never "Not live" when Domits could not check: the website may well be live.
  [WEBSITE_CHECK.FAILED]: card({
    label: "Status unknown",
    tone: "neutral",
    note: "We couldn't check your website. Reload the page to try again.",
  }),
};

export function describeDirectBookingsCard(websiteCheck) {
  return DIRECT_BOOKINGS_CARDS[websiteCheck] ?? DIRECT_BOOKINGS_CARDS[WEBSITE_CHECK.FAILED];
}
