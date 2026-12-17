import {
  MOCK_HOST_DISTRIBUTION_ENABLED,
  MOCK_ONLY_CHANNEL_FIELDS,
  createConnectSession,
  disconnectChannel,
  enableDistribution,
  getHostListings,
  refreshChannels,
  resetMockHostDistribution,
  setMockDisconnectOutcome,
  setMockEnableOutcome,
} from "./hostDistributionApi";
import { isChannexUrl } from "../utils/channexUrl";

describe("hostDistributionApi (mock)", () => {
  beforeEach(() => {
    resetMockHostDistribution();
    // The mock waits to feel like a network call; the tests do not need to.
    jest.spyOn(global, "setTimeout").mockImplementation((callback) => {
      callback();
      return 0;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("stays off by default, so a real host never sees mock data", () => {
    expect(MOCK_HOST_DISTRIBUTION_ENABLED).toBe(false);
  });

  test("a channel carries the contract's otaCode, label, channexChannelId and attentionReason, and only the marked mock extras", async () => {
    const { listings } = await getHostListings();
    const channels = listings.flatMap((listing) => listing.channels);
    const expectedKeys = [
      "attentionReason",
      "channexChannelId",
      "label",
      "otaCode",
      ...MOCK_ONLY_CHANNEL_FIELDS,
    ].sort();

    expect(channels.length).toBeGreaterThan(0);
    channels.forEach((channel) => expect(Object.keys(channel).sort()).toEqual(expectedKeys));
  });

  test("only a NEEDS_ATTENTION mock channel carries an attentionReason, and the Harbour Studio Vrbo one does", async () => {
    const { listings } = await getHostListings();
    const channels = listings.flatMap((listing) => listing.channels);

    channels
      .filter((channel) => channel.label !== "NEEDS_ATTENTION")
      .forEach((channel) => expect(channel.attentionReason).toBeNull());
    const harbourVrbo = listings
      .find((listing) => listing.title === "Harbour Studio")
      .channels.find((c) => c.otaCode === "Vrbo");
    expect(harbourVrbo.attentionReason).toBe("DISCONNECTED_OUTSIDE_DOMITS");
  });

  test("a listing keeps its missing items and timezone under distribution, with no readiness object", async () => {
    const { listings } = await getHostListings();

    listings.forEach((listing) => {
      // syncStatus is only for READY listings (#4294).
      const contractKeys = Object.keys(listing).filter((key) => key !== "syncStatus");
      expect(contractKeys.sort()).toEqual(["channels", "distribution", "propertyId", "title"]);
      if (listing.syncStatus) expect(listing.distribution.status).toBe("READY");
      expect(Object.keys(listing.distribution).sort()).toEqual(["missing", "status", "timezone"]);
    });
  });

  test("returns copies: changing a response does not change the mock", async () => {
    const first = await getHostListings();
    first.listings[0].title = "Changed by a caller";
    first.listings[0].channels.length = 0;

    const second = await getHostListings();

    expect(second.listings[0].title).toBe("Canal House");
    expect(second.listings[0].channels.length).toBeGreaterThan(0);
  });

  test("refresh moves a syncing channel to live and a disconnecting one to disconnected, and leaves the others alone", async () => {
    const answer = await refreshChannels({ propertyId: "mock-listing-live" });

    expect(Object.keys(answer)).toEqual(["listing"]);
    expect(Object.keys(answer.listing).sort()).toEqual(["channels", "distribution", "propertyId", "syncStatus", "title"]);
    expect(answer.listing.propertyId).toBe("mock-listing-live");
    expect(answer.listing.channels.map((c) => [c.otaCode, c.label])).toEqual([
      ["BookingCom", "LIVE"],
      ["Airbnb", "LIVE"],
    ]);
    const mixed = await refreshChannels({ propertyId: "mock-listing-mixed" });
    expect(mixed.listing.channels.map((c) => c.label)).toEqual(["DISCONNECTED", "DISCONNECTED", "NEEDS_ATTENTION"]);
  });

  test("refresh of an unknown listing rejects with a 404 shaped like a real request error", async () => {
    await expect(refreshChannels({ propertyId: "nope" })).rejects.toMatchObject({
      status: 404,
      method: "POST",
      responseBody: { errorCode: "DISTRIBUTION_LISTING_NOT_FOUND" },
    });
  });

  test("a connect session is a Channex address that is good for 900 seconds", async () => {
    const session = await createConnectSession({ propertyId: "mock-listing-live" });

    expect(isChannexUrl(session.iframeUrl)).toBe(true);
    expect(session.expiresInSeconds).toBe(900);
    expect(Object.keys(session).sort()).toEqual(["expiresInSeconds", "iframeUrl"]);
  });

  test("a connect session for an unknown listing rejects with a 404", async () => {
    await expect(createConnectSession({ propertyId: "nope" })).rejects.toMatchObject({
      status: 404,
      responseBody: { errorCode: "DISTRIBUTION_LISTING_NOT_FOUND" },
    });
  });

  test("a connect session for a listing that is not turned on rejects with a 409", async () => {
    await expect(createConnectSession({ propertyId: "mock-listing-not-turned-on" })).rejects.toMatchObject({
      status: 409,
      method: "POST",
      responseBody: { errorCode: "DISTRIBUTION_NOT_TURNED_ON" },
    });
  });

  describe("enableDistribution", () => {
    const statusOf = async (propertyId) => {
      const { listings } = await getHostListings();
      return listings.find((listing) => listing.propertyId === propertyId).distribution.status;
    };

    test("turns a listing on: the answer is only a status, the next read says READY, and a connect session works", async () => {
      const answer = await enableDistribution({ propertyId: "mock-listing-not-turned-on" });

      expect(answer).toEqual({ status: "PROVISIONED" });
      expect(await statusOf("mock-listing-not-turned-on")).toBe("READY");
      await expect(createConnectSession({ propertyId: "mock-listing-not-turned-on" })).resolves.toHaveProperty(
        "iframeUrl"
      );
    });

    test("is idempotent: a listing that is already READY answers ALREADY_CONNECTED and stays as it was", async () => {
      const before = (await getHostListings()).listings.find((listing) => listing.propertyId === "mock-listing-live");

      const answer = await enableDistribution({ propertyId: "mock-listing-live" });

      expect(answer).toEqual({ status: "ALREADY_CONNECTED" });
      const after = (await getHostListings()).listings.find((listing) => listing.propertyId === "mock-listing-live");
      expect(after).toEqual(before);
    });

    test("a listing in a multi-timezone country needs one of its options, and then no longer asks", async () => {
      const options = ["Asia/Jakarta", "Asia/Makassar", "Asia/Jayapura"];
      await expect(enableDistribution({ propertyId: "mock-listing-needs-timezone" })).rejects.toMatchObject({
        status: 422,
        responseBody: { errorCode: "DISTRIBUTION_TIMEZONE_CHOICE_NEEDED", options },
      });
      await expect(
        enableDistribution({ propertyId: "mock-listing-needs-timezone", chosenTimezone: "Europe/Paris" })
      ).rejects.toMatchObject({
        status: 422,
        responseBody: { errorCode: "DISTRIBUTION_TIMEZONE_INVALID_CHOICE", options },
      });

      const answer = await enableDistribution({
        propertyId: "mock-listing-needs-timezone",
        chosenTimezone: "Asia/Makassar",
      });

      expect(answer).toEqual({ status: "PROVISIONED" });
      const { listings } = await getHostListings();
      const stored = listings.find((listing) => listing.propertyId === "mock-listing-needs-timezone");
      expect(stored.distribution).toMatchObject({ status: "READY", timezone: { required: false, options: [] } });
    });

    test("a listing that is not ready rejects with a 422 and stays off", async () => {
      await expect(enableDistribution({ propertyId: "mock-listing-not-ready" })).rejects.toMatchObject({
        status: 422,
        method: "POST",
        responseBody: { errorCode: "DISTRIBUTION_LISTING_NOT_READY", missing: ["MISSING_ADDRESS", "MISSING_PRICE"] },
      });
      expect(await statusOf("mock-listing-not-ready")).toBe("NOT_ENABLED");
    });

    test("a listing that is still provisioning is resumed by turning it on again", async () => {
      expect(await statusOf("mock-listing-provisioning")).toBe("PROVISIONING");

      await expect(enableDistribution({ propertyId: "mock-listing-provisioning" })).resolves.toEqual({
        status: "PROVISIONED",
      });

      expect(await statusOf("mock-listing-provisioning")).toBe("READY");
    });

    test("an unknown listing rejects with a 404", async () => {
      await expect(enableDistribution({ propertyId: "nope" })).rejects.toMatchObject({
        status: 404,
        responseBody: { errorCode: "DISTRIBUTION_LISTING_NOT_FOUND" },
      });
    });

    test("the in-progress outcome rejects with a 409 and leaves the listing provisioning", async () => {
      setMockEnableOutcome("in-progress");

      await expect(enableDistribution({ propertyId: "mock-listing-not-turned-on" })).rejects.toMatchObject({
        status: 409,
        responseBody: { errorCode: "DISTRIBUTION_ALREADY_IN_PROGRESS" },
      });
      expect(await statusOf("mock-listing-not-turned-on")).toBe("PROVISIONING");
    });

    test("the try-again outcome answers a 503 once and leaves the listing provisioning, then turning on resumes", async () => {
      setMockEnableOutcome("try-again");

      await expect(enableDistribution({ propertyId: "mock-listing-not-turned-on" })).rejects.toMatchObject({
        status: 503,
        responseBody: { errorCode: "DISTRIBUTION_TRY_AGAIN" },
      });
      expect(await statusOf("mock-listing-not-turned-on")).toBe("PROVISIONING");

      await expect(enableDistribution({ propertyId: "mock-listing-not-turned-on" })).resolves.toEqual({
        status: "PROVISIONED",
      });
      expect(await statusOf("mock-listing-not-turned-on")).toBe("READY");
    });

    test("the not-ready outcome rejects with a 422 and the listing then reads as not ready", async () => {
      setMockEnableOutcome("not-ready");

      await expect(enableDistribution({ propertyId: "mock-listing-not-turned-on" })).rejects.toMatchObject({
        status: 422,
        responseBody: { errorCode: "DISTRIBUTION_LISTING_NOT_READY" },
      });

      const { listings } = await getHostListings();
      const stored = listings.find((listing) => listing.propertyId === "mock-listing-not-turned-on");
      expect(stored.distribution.missing).toEqual(["MISSING_PRICE"]);
    });

    test("the timezone-required outcome rejects with a 422 and the listing then asks for a timezone", async () => {
      setMockEnableOutcome("timezone-required");

      await expect(enableDistribution({ propertyId: "mock-listing-not-turned-on" })).rejects.toMatchObject({
        status: 422,
        responseBody: { errorCode: "DISTRIBUTION_TIMEZONE_CHOICE_NEEDED" },
      });

      const { listings } = await getHostListings();
      const stored = listings.find((listing) => listing.propertyId === "mock-listing-not-turned-on");
      expect(stored.distribution.timezone.required).toBe(true);
    });

    test("resetting the mock also resets the outcome", async () => {
      setMockEnableOutcome("in-progress");
      resetMockHostDistribution();

      await expect(enableDistribution({ propertyId: "mock-listing-not-turned-on" })).resolves.toEqual({
        status: "PROVISIONED",
      });
    });
  });

  describe("disconnectChannel", () => {
    const LIVE = { propertyId: "mock-listing-live", channexChannelId: "mock-channel-BookingCom" };
    const MIXED = "mock-listing-mixed";
    const channelOf = async ({ propertyId, channexChannelId }) => {
      const { listings } = await getHostListings();
      return listings
        .find((listing) => listing.propertyId === propertyId)
        ?.channels.find((c) => c.channexChannelId === channexChannelId);
    };

    test("answers with the channel only, DISCONNECTING, and the next read agrees", async () => {
      await expect(disconnectChannel(LIVE)).resolves.toEqual({
        channel: { channexChannelId: "mock-channel-BookingCom", otaCode: "BookingCom", label: "DISCONNECTING" },
      });
      expect((await channelOf(LIVE)).label).toBe("DISCONNECTING");
    });

    test("leaves the listing's other channels alone", async () => {
      await disconnectChannel(LIVE);

      const { listings } = await getHostListings();
      const listing = listings.find((l) => l.propertyId === LIVE.propertyId);
      expect(listing.channels.find((c) => c.otaCode === "Airbnb").label).toBe("SYNCING");
    });

    test("a Refresh afterwards shows it DISCONNECTED", async () => {
      await disconnectChannel(LIVE);

      const { listing } = await refreshChannels({ propertyId: LIVE.propertyId });

      expect(listing.channels.find((c) => c.channexChannelId === LIVE.channexChannelId).label).toBe("DISCONNECTED");
    });

    test("a channel switched off outside Domits answers DISCONNECTED at once, without a DISCONNECTING step, and loses its attentionReason", async () => {
      const vrbo = { propertyId: MIXED, channexChannelId: "mock-channel-mixed-Vrbo" };
      expect((await channelOf(vrbo)).attentionReason).toBe("DISCONNECTED_OUTSIDE_DOMITS");

      const answer = await disconnectChannel(vrbo);

      expect(answer).toEqual({
        channel: { channexChannelId: vrbo.channexChannelId, otaCode: "Vrbo", label: "DISCONNECTED" },
      });
      expect(await channelOf(vrbo)).toMatchObject({ label: "DISCONNECTED", attentionReason: null });
    });

    test("a second click on a channel that is DISCONNECTING answers DISCONNECTING again, not an error", async () => {
      await expect(
        disconnectChannel({ propertyId: MIXED, channexChannelId: "mock-channel-mixed-BookingCom" })
      ).resolves.toMatchObject({ channel: { label: "DISCONNECTING" } });
    });

    test("a channel that is already off answers DISCONNECTED and stays off", async () => {
      const target = { propertyId: MIXED, channexChannelId: "mock-channel-mixed-Airbnb" };

      const answer = await disconnectChannel(target);

      expect(answer.channel.label).toBe("DISCONNECTED");
      expect((await channelOf(target)).label).toBe("DISCONNECTED");
    });

    test.each([
      [
        "a channel that is not on the listing",
        { ...LIVE, channexChannelId: "nope" },
        404,
        "DISTRIBUTION_CHANNEL_NOT_FOUND",
      ],
      ["a channel of another listing", { ...LIVE, propertyId: MIXED }, 404, "DISTRIBUTION_CHANNEL_NOT_FOUND"],
      ["an unknown listing", { ...LIVE, propertyId: "nope" }, 404, "DISTRIBUTION_LISTING_NOT_FOUND"],
      [
        "a listing that is not turned on",
        { ...LIVE, propertyId: "mock-listing-not-turned-on" },
        409,
        "DISTRIBUTION_NOT_TURNED_ON",
      ],
    ])("%s rejects with %i %s", async (_name, args, status, errorCode) => {
      await expect(disconnectChannel(args)).rejects.toMatchObject({
        status,
        method: "POST",
        responseBody: { errorCode },
      });
    });

    test.each([
      ["not-configured", 503, "DISTRIBUTION_NOT_CONFIGURED"],
      ["not-turned-on", 409, "DISTRIBUTION_NOT_TURNED_ON"],
      ["try-again", 503, "DISTRIBUTION_TRY_AGAIN"],
    ])("the %s outcome rejects with %i %s and leaves the channel as it was", async (outcome, status, errorCode) => {
      setMockDisconnectOutcome(outcome);

      await expect(disconnectChannel(LIVE)).rejects.toMatchObject({ status, responseBody: { errorCode } });
      expect((await channelOf(LIVE)).label).toBe("LIVE");
    });

    test("the try-again outcome answers once, then the next turn-off succeeds", async () => {
      setMockDisconnectOutcome("try-again");
      await disconnectChannel(LIVE).catch(() => {});

      await expect(disconnectChannel(LIVE)).resolves.toMatchObject({ channel: { label: "DISCONNECTING" } });
    });

    test("the not-found outcome rejects with a 404 and the channel is gone on the next read", async () => {
      setMockDisconnectOutcome("not-found");

      await expect(disconnectChannel(LIVE)).rejects.toMatchObject({
        status: 404,
        responseBody: { errorCode: "DISTRIBUTION_CHANNEL_NOT_FOUND" },
      });
      expect(await channelOf(LIVE)).toBeUndefined();
    });

    test("some channels have upcoming bookings and some have none, for the confirm dialog", async () => {
      const { listings } = await getHostListings();
      const counts = listings.flatMap((listing) => listing.channels.map((c) => c.upcomingBookingCount));

      expect(counts).toContain(0);
      expect(counts).toContain(1);
      expect(counts.some((count) => count > 1)).toBe(true);
    });

    test("resetting the mock also resets the outcome", async () => {
      setMockDisconnectOutcome("not-configured");
      resetMockHostDistribution();

      await expect(disconnectChannel(LIVE)).resolves.toHaveProperty("channel");
    });
  });
});
