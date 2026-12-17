import {
  LISTING_VIEW,
  PLATFORMS,
  describeListingView,
  describePlatformCard,
  describeMissingItems,
} from "./distributionStates";
import { PLATFORM_LOGOS } from "./platformLogos";

const channel = (otaCode, label) => ({ channexChannelId: `c-${otaCode}`, otaCode, label });
const listing = (overrides = {}) => ({
  propertyId: "p1",
  distribution: { status: "READY", missing: [] },
  channels: [],
  ...overrides,
});

describe("PLATFORMS", () => {
  test("no platform carries a permanent card note: the Vrbo bookings note lives in the Vrbo connect popup", () => {
    expect(PLATFORMS.filter((platform) => platform.note)).toEqual([]);
  });
});

describe("describeListingView", () => {
  test.each([
    ["a ready, provisioned listing", listing(), LISTING_VIEW.CARDS],
    [
      "a listing that is not ready",
      listing({ distribution: { status: "NOT_ENABLED", missing: ["MISSING_PRICE"] } }),
      LISTING_VIEW.NOT_READY,
    ],
    ["a listing that is being set up", listing({ distribution: { status: "PROVISIONING" } }), LISTING_VIEW.SETTING_UP],
    [
      "a listing with missing items that is also being set up",
      listing({ distribution: { status: "PROVISIONING", missing: ["MISSING_PRICE"] } }),
      LISTING_VIEW.NOT_READY,
    ],
    ["a listing not turned on yet", listing({ distribution: { status: "NOT_ENABLED" } }), LISTING_VIEW.CARDS],
  ])("%s", (_name, input, expected) => {
    expect(describeListingView(input)).toBe(expected);
  });
});

describe("describePlatformCard", () => {
  const booking = (input) => describePlatformCard(input, "BookingCom");

  test.each([
    ["not turned on", listing({ distribution: { status: "NOT_ENABLED" } }), "Not connected", "neutral", false, false],
    ["turned on, no channel for this OTA", listing(), "Not connected", "neutral", false, false],
    ["channel syncing", listing({ channels: [channel("BookingCom", "SYNCING")] }), "Syncing…", "pending", true, false],
    ["channel live", listing({ channels: [channel("BookingCom", "LIVE")] }), "Live", "success", true, false],
    [
      "channel disconnecting",
      listing({ channels: [channel("BookingCom", "DISCONNECTING")] }),
      "Disconnecting…",
      "pending",
      false,
      true,
    ],
    [
      "channel disconnected",
      listing({ channels: [channel("BookingCom", "DISCONNECTED")] }),
      "Disconnected",
      "neutral",
      false,
      false,
    ],
    [
      "channel needing attention",
      listing({ channels: [channel("BookingCom", "NEEDS_ATTENTION")] }),
      "Needs attention",
      "error",
      true,
      false,
    ],
  ])("%s", (_name, input, label, tone, switchOn, switchDisabled) => {
    expect(booking(input)).toMatchObject({ label, tone, switchOn, switchDisabled });
  });

  test("reads only the channel of the requested OTA", () => {
    const input = listing({ channels: [channel("Airbnb", "LIVE"), channel("BookingCom", "SYNCING")] });

    expect(describePlatformCard(input, "Airbnb").label).toBe("Live");
    expect(describePlatformCard(input, "BookingCom").label).toBe("Syncing…");
    expect(describePlatformCard(input, "Vrbo").label).toBe("Not connected");
  });

  test("UNKNOWN reads as a neutral status that is on but locked, never as Live", () => {
    const state = booking(listing({ channels: [channel("BookingCom", "UNKNOWN")] }));

    expect(state).toMatchObject({ label: "Status unknown", tone: "neutral", switchOn: true, switchDisabled: true });
    expect(state.note).toBe("We couldn't check this connection. Click Refresh to try again.");
  });

  test.each(["SOMETHING_NEW", "", "constructor", "toString"])(
    "the label %p is outside the list, so it reads like UNKNOWN and never as Live",
    (label) => {
      const state = booking(listing({ channels: [channel("BookingCom", label)] }));

      expect(state).toEqual(booking(listing({ channels: [channel("BookingCom", "UNKNOWN")] })));
      expect(state.label).not.toBe("Live");
    }
  );

  test("names the platform in the sentence for a channel that needs attention", () => {
    const state = describePlatformCard(listing({ channels: [channel("Vrbo", "NEEDS_ATTENTION")] }), "Vrbo");

    expect(state.note).toBe("Something needs your attention on Vrbo.");
  });

  describe("the note for a channel that needs attention, by attentionReason", () => {
    const attention = (otaCode, attentionReason) =>
      describePlatformCard(
        listing({ channels: [{ ...channel(otaCode, "NEEDS_ATTENTION"), attentionReason }] }),
        otaCode
      );

    test.each([
      ["BookingCom", "Booking.com"],
      ["Airbnb", "Airbnb"],
      ["Vrbo", "Vrbo"],
    ])("a %s channel switched off outside Domits says so and names %s", (otaCode, name) => {
      expect(attention(otaCode, "DISCONNECTED_OUTSIDE_DOMITS").note).toBe(
        `This was switched off outside Domits. Close your dates on ${name} yourself.`
      );
    });

    test("a failed turn-off says it did not work and what to do next", () => {
      expect(attention("Vrbo", "DISCONNECT_FAILED").note).toBe(
        "Turning this off didn't work. Try again, or contact support if it keeps failing."
      );
    });

    test.each([
      [null],
      [undefined],
      ["SOMETHING_NEW"],
      [""],
      ["constructor"],
      ["toString"],
      [["DISCONNECT_FAILED"]],
      [{}],
    ])("the reason %p falls back to the generic sentence", (reason) => {
      expect(attention("Vrbo", reason).note).toBe("Something needs your attention on Vrbo.");
    });

    test("a reason on a label other than NEEDS_ATTENTION is ignored", () => {
      const state = describePlatformCard(
        listing({ channels: [{ ...channel("Vrbo", "LIVE"), attentionReason: "DISCONNECT_FAILED" }] }),
        "Vrbo"
      );

      expect(state.note).toBeNull();
    });

    test("the card keeps its error look and its switch whatever the reason", () => {
      expect(attention("Vrbo", "DISCONNECT_FAILED")).toMatchObject({
        label: "Needs attention",
        tone: "error",
        switchOn: true,
        switchDisabled: false,
      });
    });
  });

  test("has no note in the states that need none", () => {
    expect(booking(listing({ channels: [channel("BookingCom", "LIVE")] })).note).toBeNull();
  });

  test("tells the host where to see the result of a disconnect, without promising a duration", () => {
    const state = booking(listing({ channels: [channel("BookingCom", "DISCONNECTING")] }));

    expect(state.note).toBe("Click Refresh in a few minutes to see the result.");
    expect(state.tone).toBe("pending");
  });

  test.each(["BookingCom", "Airbnb", "Vrbo"])("a disconnected %s card has no note", (otaCode) => {
    const state = describePlatformCard(listing({ channels: [channel(otaCode, "DISCONNECTED")] }), otaCode);

    expect(state.note).toBeNull();
    expect(state).toMatchObject({ label: "Disconnected", switchOn: false, switchDisabled: false });
  });

  describe("the note for a channel that is on but has no id", () => {
    const UNIDENTIFIED = "We couldn't identify this connection. Click Refresh to try again.";
    const withoutId = (label, channexChannelId) => listing({ channels: [{ otaCode: "BookingCom", label, channexChannelId }] });

    test.each([
      ["LIVE", undefined],
      ["SYNCING", undefined],
      ["LIVE", null],
      ["LIVE", ""],
    ])("tells the host why the switch is locked: %s with id %j", (label, channexChannelId) => {
      expect(booking(withoutId(label, channexChannelId)).note).toBe(UNIDENTIFIED);
    });

    test("shows nothing when the channel has an id", () => {
      expect(booking(withoutId("LIVE", "c-BookingCom")).note).toBeNull();
    });

    test.each(["DISCONNECTED", "DISCONNECTING"])("shows no unidentified note for a switch that is off: %s", (label) => {
      expect(booking(withoutId(label, undefined)).note).not.toBe(UNIDENTIFIED);
    });

    test("keeps the own note of a channel that needs attention or is unknown", () => {
      expect(booking(withoutId("NEEDS_ATTENTION", undefined)).note).toBe("Something needs your attention on Booking.com.");
      expect(booking(withoutId("SOMETHING_NEW", undefined)).note).toBe("We couldn't check this connection. Click Refresh to try again.");
    });
  });

  describe("the sentence under the platform name", () => {
    test.each([
      ["not connected", listing(), "Turn on to sync prices, availability and bookings with Booking.com."],
      ["live", listing({ channels: [channel("BookingCom", "LIVE")] }), "Prices, availability and bookings are in sync."],
      [
        "syncing",
        listing({ channels: [channel("BookingCom", "SYNCING")] }),
        "Sending your prices and availability. This can take a few minutes.",
      ],
      ["disconnected", listing({ channels: [channel("BookingCom", "DISCONNECTED")] }), "Turn the switch on to connect again."],
    ])("%s: says what the state means for the host", (_name, input, description) => {
      expect(booking(input).description).toBe(description);
    });

    test("a not-connected tile says what turning on does, naming the platform", () => {
      expect(describePlatformCard(listing(), "Vrbo").description).toBe(
        "Turn on to sync prices, availability and bookings with Vrbo."
      );
    });

    test("a new platform starts as Not connected, with its own name (#4322)", () => {
      expect(describePlatformCard(listing(), "TripCom")).toMatchObject({
        label: "Not connected",
        switchOn: false,
        switchDisabled: false,
        description: "Turn on to sync prices, availability and bookings with Trip.com.",
      });
    });

    test.each(["NEEDS_ATTENTION", "DISCONNECTING", "UNKNOWN"])(
      "%s has none: its note already explains it, and two sentences would repeat each other",
      (label) => {
        expect(booking(listing({ channels: [channel("BookingCom", label)] })).description).toBeNull();
      }
    );
  });

  describe("while the turn-off request runs", () => {
    test.each([
      ["a live channel", listing({ channels: [channel("BookingCom", "LIVE")] })],
      ["a channel needing attention", listing({ channels: [channel("BookingCom", "NEEDS_ATTENTION")] })],
      ["a channel that is not there", listing()],
    ])("%s reads Turning off…, off and locked, with no note", (_name, input) => {
      expect(describePlatformCard(input, "BookingCom", { turningOff: true })).toEqual({
        label: "Turning off…",
        tone: "pending",
        switchOn: false,
        switchDisabled: true,
        note: null,
        description: "Closing your dates on Booking.com before disconnecting.",
      });
    });

    test("Vrbo, like Booking.com, says its dates are closed before disconnecting", () => {
      expect(describePlatformCard(listing(), "Vrbo", { turningOff: true }).description).toBe(
        "Closing your dates on Vrbo before disconnecting."
      );
    });

    test("Airbnb says the listing reopens there, because Airbnb does not stay closed after a disconnect", () => {
      expect(describePlatformCard(listing(), "Airbnb", { turningOff: true }).description).toBe(
        "Turning off Airbnb. Your listing will reopen there with Airbnb's own prices and calendar."
      );
    });

    test("only for the OTA being turned off: the others read as they do", () => {
      const input = listing({ channels: [channel("BookingCom", "LIVE"), channel("Airbnb", "LIVE")] });

      expect(describePlatformCard(input, "Airbnb").label).toBe("Live");
      expect(describePlatformCard(input, "Airbnb", { turningOff: false }).label).toBe("Live");
    });
  });
});

describe("describeMissingItems", () => {
  const EDITOR = "/hostdashboard/property?ID=p7";
  const texts = (items) => items.map((item) => item.text);

  test("turns missing-item codes into one sentence each, in the order the backend gave", () => {
    const items = describeMissingItems(["NOT_PUBLISHED", "MISSING_ADDRESS", "MISSING_GUESTS", "MISSING_PRICE"], "p7");

    expect(texts(items)).toEqual([
      "Publish your listing first",
      "Add the address",
      "Add the maximum number of guests",
      "Add a price",
    ]);
  });

  test("links publishing to the Listings page, where the Publish action is", () => {
    expect(describeMissingItems(["NOT_PUBLISHED"], "p7")).toEqual([
      { text: "Publish your listing first", href: "/hostdashboard/listings" },
    ]);
  });

  test("links address, guests and price to this listing's editor", () => {
    const items = describeMissingItems(["MISSING_ADDRESS", "MISSING_GUESTS", "MISSING_PRICE"], "p7");

    expect(items.map((item) => item.href)).toEqual([EDITOR, EDITOR, EDITOR]);
  });

  test("encodes the listing id in the editor link", () => {
    expect(describeMissingItems(["MISSING_PRICE"], "a&b")[0].href).toBe("/hostdashboard/property?ID=a%26b");
  });

  test("falls back to one generic sentence, linked to the editor, when no code is known", () => {
    const generic = [{ text: "Complete your listing first", href: EDITOR }];

    expect(describeMissingItems([], "p7")).toEqual(generic);
    expect(describeMissingItems(["SOMETHING_NEW"], "p7")).toEqual(generic);
  });

  test("drops unknown codes next to known ones", () => {
    expect(texts(describeMissingItems(["MISSING_PRICE", "SOMETHING_NEW"], "p7"))).toEqual(["Add a price"]);
  });
});

describe("PLATFORMS", () => {
  test("lists the platforms in a fixed order, the first three first (#4322)", () => {
    expect(PLATFORMS.map((platform) => platform.name)).toEqual([
      "Booking.com",
      "Airbnb",
      "Vrbo",
      "Expedia",
      "Agoda",
      "Trip.com",
      "Hopper Homes",
      "Google Vacation Rentals",
    ]);
    expect(PLATFORMS.map((platform) => platform.otaCode)).toEqual([
      "BookingCom",
      "Airbnb",
      "Vrbo",
      "Expedia",
      "Agoda",
      "TripCom",
      "HopperHomes",
      "GoogleVacationRentals",
    ]);
  });

  test("every platform has a logo", () => {
    expect(PLATFORMS.filter((platform) => !PLATFORM_LOGOS[platform.otaCode])).toEqual([]);
  });
});

// Hopper Homes too: the Channex connect screen does not offer it (checked 17 Dec), so it cannot be connected yet.
test.each(["GoogleVacationRentals", "HopperHomes"])("%s is not available yet", (otaCode) => {
  expect(describePlatformCard(listing(), otaCode)).toMatchObject({
    label: "Not available yet",
    switchOn: false,
    switchDisabled: true,
  });
});

describe("a platform that is not available yet (Google Vacation Rentals, #4322)", () => {
  const google = (input) => describePlatformCard(input, "GoogleVacationRentals");
  const NOT_AVAILABLE = {
    label: "Not available yet",
    tone: "neutral",
    switchOn: false,
    switchDisabled: true,
    note: null,
    description: null,
  };

  test("shows Not available yet with its switch off and locked", () => {
    expect(google(listing())).toEqual(NOT_AVAILABLE);
  });

  test("stays the same whatever channel data comes in", () => {
    expect(google(listing({ channels: [channel("GoogleVacationRentals", "LIVE")] }))).toEqual(NOT_AVAILABLE);
  });

  test("stays the same while another platform is being turned off", () => {
    expect(describePlatformCard(listing(), "GoogleVacationRentals", { turningOff: true })).toEqual(NOT_AVAILABLE);
  });
});
