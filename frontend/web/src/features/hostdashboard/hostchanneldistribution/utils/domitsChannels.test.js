import { WEBSITE_CHECK, describeDirectBookingsCard, describeDomitsOtaCard } from "./domitsChannels";

const listing = (missing) => ({ propertyId: "p1", distribution: { status: "READY", missing } });

// The two Domits cards come first on the Distribution tab (#4322, asked by Stefan 17 Dec). They have no switch:
// they say whether the listing is live, and link to the page that makes it live when it is not.
describe("describeDomitsOtaCard", () => {
  test("a published listing is live on domits.com", () => {
    expect(describeDomitsOtaCard(listing([]))).toEqual({
      label: "Live",
      tone: "success",
      description: "Guests can book this listing on domits.com.",
      note: null,
      link: null,
    });
  });

  test("a listing that only misses a price is still published, so still live", () => {
    expect(describeDomitsOtaCard(listing(["MISSING_PRICE"])).label).toBe("Live");
  });

  test("an unpublished listing is not live, and links to the Listings page where it is published", () => {
    expect(describeDomitsOtaCard(listing(["NOT_PUBLISHED", "MISSING_PRICE"]))).toEqual({
      label: "Not live",
      tone: "neutral",
      description: "Publish your listing to make it bookable on domits.com.",
      note: null,
      link: { text: "Publish your listing", href: "/hostdashboard/listings" },
    });
  });
});

describe("describeDirectBookingsCard", () => {
  test("a published website is live", () => {
    expect(describeDirectBookingsCard(WEBSITE_CHECK.LIVE)).toEqual({
      label: "Live",
      tone: "success",
      description: "Guests can book this listing on your own website.",
      note: null,
      link: null,
    });
  });

  test("no website, or a draft, is not live and links to the Website page", () => {
    expect(describeDirectBookingsCard(WEBSITE_CHECK.NOT_LIVE)).toEqual({
      label: "Not live",
      tone: "neutral",
      description: "Let guests book this listing on your own website.",
      note: null,
      link: { text: "Build your website", href: "/hostdashboard/website" },
    });
  });

  test("while checking, it says so and links nowhere", () => {
    expect(describeDirectBookingsCard(WEBSITE_CHECK.CHECKING)).toEqual({
      label: "Checking…",
      tone: "pending",
      description: null,
      note: null,
      link: null,
    });
  });

  // Never "Not live" when Domits could not check: the website may well be live.
  test("when the check fails, the status is unknown and the host is told what to do", () => {
    expect(describeDirectBookingsCard(WEBSITE_CHECK.FAILED)).toEqual({
      label: "Status unknown",
      tone: "neutral",
      description: null,
      note: "We couldn't check your website. Reload the page to try again.",
      link: null,
    });
  });
});
