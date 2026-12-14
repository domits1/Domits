import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { DirectBookingWebsiteRatePlanService } from "../../functions/PropertyHandler/business/service/directBookingWebsiteRatePlanService.js";
import {
  WEBSITE_PLAN_CACHE_MS,
  WEBSITE_PLAN_READ_TIMEOUT_MS,
  WebsiteElitePageSettings,
} from "../../functions/PropertyHandler/business/service/websiteElitePageSettings.js";
import {
  ELITE_WITHOUT_SUBSCRIPTION_ROW,
  PAID_ELITE_ROW,
  buildRatePlanRepository,
  expectNoPlanRead,
  expectOnlyCurrentPlanRead,
  ratePlanRow,
} from "./support/existingSiteRender.js";

const HOST_ID = "host-1";
const SITE_PAGES = { gallery: { enabled: true, navLabel: "Gallery" } };
const ENDING_ELITE_ROW = ratePlanRow({ plan: "elite", effective_until: new Date(Date.now() + 86_400_000) });
const ENDED_ELITE_ROW = ratePlanRow({ plan: "elite", effective_until: new Date(Date.now() - 60_000) });

const overridesWithPages = () => ({ heroTitle: "Villa", sitePages: SITE_PAGES, ctaLabel: "Book" });

const buildPageSettings = (ratePlanRepository) =>
  new WebsiteElitePageSettings(new DirectBookingWebsiteRatePlanService(ratePlanRepository, {}));

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("serving page settings in the overrides of a site", () => {
  it.each([
    ["overrides without page settings", { heroTitle: "Villa", ctaLabel: "Book" }],
    ["empty overrides", {}],
    ["null", null],
    ["undefined", undefined],
    ["an array", [{ sitePages: SITE_PAGES }]],
    ["a string", "sitePages"],
  ])("returns %s as they are and still tells the plan of the host", async (_label, overrides) => {
    const ratePlanRepository = buildRatePlanRepository(PAID_ELITE_ROW);

    const served = await buildPageSettings(ratePlanRepository).servePublicSiteSettings({ hostId: HOST_ID, overrides });

    expect(served).toEqual({ overrides, allowsEliteSiteFeatures: true });
    expectOnlyCurrentPlanRead(ratePlanRepository);
  });

  it.each([
    ["a paid Elite plan", PAID_ELITE_ROW],
    ["an Elite plan without a subscription or an end date", ELITE_WITHOUT_SUBSCRIPTION_ROW],
    ["an Elite plan whose end date is still ahead", ENDING_ELITE_ROW],
  ])("keeps the page settings for a host with %s", async (_label, row) => {
    const ratePlanRepository = buildRatePlanRepository(row);
    const overrides = overridesWithPages();

    const served = await buildPageSettings(ratePlanRepository).servePublicSiteSettings({ hostId: HOST_ID, overrides });

    expect(served.overrides).toBe(overrides);
    expect(served.allowsEliteSiteFeatures).toBe(true);
    expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledTimes(1);
    expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledWith(HOST_ID);
  });

  it.each([
    ["an Essentials plan", ratePlanRow()],
    ["no current plan", null],
    ["an Elite plan whose end date has passed", ENDED_ELITE_ROW],
  ])("drops only the page settings for a host with %s, without changing the stored overrides", async (_label, row) => {
    const ratePlanRepository = buildRatePlanRepository(row);
    const overrides = overridesWithPages();

    const served = await buildPageSettings(ratePlanRepository).servePublicSiteSettings({ hostId: HOST_ID, overrides });

    expect(JSON.stringify(served.overrides)).toBe(JSON.stringify({ heroTitle: "Villa", ctaLabel: "Book" }));
    expect(served.allowsEliteSiteFeatures).toBe(false);
    expect(overrides).toEqual(overridesWithPages());
    expectOnlyCurrentPlanRead(ratePlanRepository);
  });

  it("drops the page settings and logs, without failing, when the plan cannot be read", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const ratePlanRepository = buildRatePlanRepository();
    ratePlanRepository.findCurrentByAccountId.mockRejectedValue(new Error("connection timed out"));

    const served = await buildPageSettings(ratePlanRepository).servePublicSiteSettings({
      hostId: HOST_ID,
      overrides: overridesWithPages(),
    });

    expect(served).toEqual({ overrides: { heroTitle: "Villa", ctaLabel: "Book" }, allowsEliteSiteFeatures: false });
    expect(consoleError).toHaveBeenCalledTimes(1);
  });

  it("drops the page settings without reading a plan when the site has no host", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const ratePlanRepository = buildRatePlanRepository(PAID_ELITE_ROW);

    const served = await buildPageSettings(ratePlanRepository).servePublicSiteSettings({
      hostId: "",
      overrides: overridesWithPages(),
    });

    expect(served).toEqual({ overrides: { heroTitle: "Villa", ctaLabel: "Book" }, allowsEliteSiteFeatures: false });
    expectNoPlanRead(ratePlanRepository);
  });
});

describe("the plan read of public renders", () => {
  const serve = (pageSettings, hostId = HOST_ID) =>
    pageSettings.servePublicSiteSettings({ hostId, overrides: overridesWithPages() });

  it("reads the plan of a host once for renders at the same time or within a minute, and again after it", async () => {
    jest.useFakeTimers();
    const ratePlanRepository = buildRatePlanRepository(PAID_ELITE_ROW);
    const pageSettings = buildPageSettings(ratePlanRepository);

    await Promise.all([serve(pageSettings), serve(pageSettings)]);
    await jest.advanceTimersByTimeAsync(WEBSITE_PLAN_CACHE_MS - 1);
    expect((await serve(pageSettings)).allowsEliteSiteFeatures).toBe(true);
    expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(1);
    const planOf = async (accountId) => (accountId === HOST_ID ? PAID_ELITE_ROW : null);
    ratePlanRepository.findCurrentByAccountId.mockImplementation(planOf);
    const flags = [];
    for (const hostId of [HOST_ID, "host-2", HOST_ID, "host-2"]) {
      flags.push((await serve(pageSettings, hostId)).allowsEliteSiteFeatures);
    }

    expect(flags).toEqual([true, false, true, false]);
    expect(ratePlanRepository.findCurrentByAccountId.mock.calls).toEqual([[HOST_ID], [HOST_ID], ["host-2"]]);
  });

  it("drops the expired reads of hosts that do not come back once another host is read", async () => {
    jest.useFakeTimers();
    const pageSettings = buildPageSettings(buildRatePlanRepository(PAID_ELITE_ROW));

    await Promise.all([serve(pageSettings, "host-2"), serve(pageSettings, "host-3")]);
    await jest.advanceTimersByTimeAsync(WEBSITE_PLAN_CACHE_MS);
    await serve(pageSettings);

    expect([...pageSettings.sharedPlanReads.keys()]).toEqual([HOST_ID]);
  });

  it("does not keep a failed read, so the next render reads again", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const ratePlanRepository = buildRatePlanRepository(PAID_ELITE_ROW);
    ratePlanRepository.findCurrentByAccountId.mockRejectedValueOnce(new Error("connection timed out"));
    const pageSettings = buildPageSettings(ratePlanRepository);

    expect((await serve(pageSettings)).allowsEliteSiteFeatures).toBe(false);
    expect((await serve(pageSettings)).allowsEliteSiteFeatures).toBe(true);
    expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledTimes(2);
  });

  it("gives the short form while a slow read runs and starts no second read for the host", async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    let answer;
    const ratePlanRepository = buildRatePlanRepository();
    ratePlanRepository.findCurrentByAccountId.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const pageSettings = buildPageSettings(ratePlanRepository);
    const served = [];

    serve(pageSettings).then((value) => served.push(value.allowsEliteSiteFeatures));
    await jest.advanceTimersByTimeAsync(WEBSITE_PLAN_READ_TIMEOUT_MS);
    serve(pageSettings).then((value) => served.push(value.allowsEliteSiteFeatures));
    answer(PAID_ELITE_ROW);
    await jest.advanceTimersByTimeAsync(0);

    expect(served).toEqual([false, true]);
    expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledTimes(1);
  });

  it("starts a new read once a read has hung for a minute", async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const ratePlanRepository = buildRatePlanRepository(PAID_ELITE_ROW);
    ratePlanRepository.findCurrentByAccountId.mockReturnValueOnce(new Promise(() => undefined));
    const pageSettings = buildPageSettings(ratePlanRepository);
    const served = [];

    serve(pageSettings).then((value) => served.push(value.allowsEliteSiteFeatures));
    await jest.advanceTimersByTimeAsync(WEBSITE_PLAN_CACHE_MS);
    served.push((await serve(pageSettings)).allowsEliteSiteFeatures);

    expect(served).toEqual([false, true]);
    expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledTimes(2);
  });
});

describe("deciding at publish whether a host may have several properties", () => {
  it.each([
    ["a paid Elite plan", PAID_ELITE_ROW, true],
    ["an Essentials plan", ratePlanRow(), false],
  ])("answers for %s", async (_label, row, expected) => {
    expect(await buildPageSettings(buildRatePlanRepository(row)).allowsSiteProperties(HOST_ID)).toBe(expected);
  });

  it("answers no and logs once when the plan cannot be read, so the publish goes on without the list", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const ratePlanService = { getCurrentEntitlements: jest.fn().mockRejectedValue(new Error("connection timed out")) };

    expect(await new WebsiteElitePageSettings(ratePlanService).allowsSiteProperties(HOST_ID)).toBe(false);
    expect(consoleError).toHaveBeenCalledTimes(1);
  });
});

describe("serving page settings in a draft preview", () => {
  const draft = (overrides = {}) => ({
    id: "draft-1",
    hostId: HOST_ID,
    templateKey: "panorama-landing",
    contentOverrides: { heroTitle: "Draft villa" },
    themeOverrides: {},
    publishedContentOverrides: { heroTitle: "Live villa" },
    publishedThemeOverrides: {},
    ...overrides,
  });

  it("returns a draft without page settings as it is and reads no plan", async () => {
    const ratePlanRepository = buildRatePlanRepository(PAID_ELITE_ROW);
    const storedDraft = draft();

    const served = await buildPageSettings(ratePlanRepository).servePageSettingsOnDraft(storedDraft);

    expect(served).toBe(storedDraft);
    expectNoPlanRead(ratePlanRepository);
  });

  it.each([
    ["the draft overrides", { contentOverrides: { heroTitle: "Draft villa", sitePages: SITE_PAGES } }],
    ["the published overrides", { publishedContentOverrides: { heroTitle: "Live villa", sitePages: SITE_PAGES } }],
    [
      "both overrides",
      {
        contentOverrides: { heroTitle: "Draft villa", sitePages: SITE_PAGES },
        publishedContentOverrides: { heroTitle: "Live villa", sitePages: SITE_PAGES },
      },
    ],
  ])(
    "drops page settings in %s for an Essentials host with one plan read of the draft's own host",
    async (_label, fields) => {
      const consoleError = jest.spyOn(console, "error");
      const ratePlanRepository = buildRatePlanRepository(ratePlanRow());
      const storedDraft = draft(fields);

      const served = await buildPageSettings(ratePlanRepository).servePageSettingsOnDraft(storedDraft);

      expect(JSON.stringify(served)).toBe(JSON.stringify(draft()));
      expect(storedDraft).toEqual(draft(fields));
      expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledTimes(1);
      expect(ratePlanRepository.findCurrentByAccountId).toHaveBeenCalledWith(HOST_ID);
      expectOnlyCurrentPlanRead(ratePlanRepository);
      expect(consoleError).not.toHaveBeenCalled();
    }
  );

  it("drops page settings in a draft of a host without a plan row by reading only the current plan", async () => {
    const consoleError = jest.spyOn(console, "error");
    const ratePlanRepository = buildRatePlanRepository(null);
    const storedDraft = draft({
      contentOverrides: { heroTitle: "Draft villa", sitePages: SITE_PAGES },
      publishedContentOverrides: { heroTitle: "Live villa", sitePages: SITE_PAGES },
    });

    const served = await buildPageSettings(ratePlanRepository).servePageSettingsOnDraft(storedDraft);

    expect(JSON.stringify(served)).toBe(JSON.stringify(draft()));
    expectOnlyCurrentPlanRead(ratePlanRepository);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it.each([
    ["a paid Elite plan", PAID_ELITE_ROW],
    ["an Elite plan without a subscription or an end date", ELITE_WITHOUT_SUBSCRIPTION_ROW],
  ])("keeps page settings in a draft of a host with %s", async (_label, row) => {
    const storedDraft = draft({
      contentOverrides: { heroTitle: "Draft villa", sitePages: SITE_PAGES },
      publishedContentOverrides: { heroTitle: "Live villa", sitePages: SITE_PAGES },
    });

    const served = await buildPageSettings(buildRatePlanRepository(row)).servePageSettingsOnDraft(storedDraft);

    expect(served).toBe(storedDraft);
  });
});

describe("a plan read that does not answer", () => {
  const unansweredRepository = () => {
    const ratePlanRepository = buildRatePlanRepository();
    ratePlanRepository.findCurrentByAccountId.mockReturnValue(new Promise(() => undefined));
    return ratePlanRepository;
  };

  it("drops the page settings of a site and of a draft and logs, once the time limit has passed", async () => {
    jest.useFakeTimers();
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const pageSettings = new WebsiteElitePageSettings(
      new DirectBookingWebsiteRatePlanService(unansweredRepository(), {}),
      { planReadTimeoutMs: 20 }
    );
    const served = [];

    pageSettings
      .servePublicSiteSettings({ hostId: HOST_ID, overrides: overridesWithPages() })
      .then((value) => served.push(value.overrides));
    pageSettings
      .servePageSettingsOnDraft({
        id: "draft-1",
        hostId: HOST_ID,
        contentOverrides: overridesWithPages(),
        publishedContentOverrides: overridesWithPages(),
      })
      .then((value) => served.push(value));
    await jest.advanceTimersByTimeAsync(20);

    expect(served).toEqual([
      { heroTitle: "Villa", ctaLabel: "Book" },
      {
        id: "draft-1",
        hostId: HOST_ID,
        contentOverrides: { heroTitle: "Villa", ctaLabel: "Book" },
        publishedContentOverrides: { heroTitle: "Villa", ctaLabel: "Book" },
      },
    ]);
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  it("waits for the default time limit and not longer", async () => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const pageSettings = buildPageSettings(unansweredRepository());
    let served;

    pageSettings.servePublicSiteSettings({ hostId: HOST_ID, overrides: overridesWithPages() }).then((value) => {
      served = value.overrides;
    });
    await jest.advanceTimersByTimeAsync(WEBSITE_PLAN_READ_TIMEOUT_MS - 1);
    expect(served).toBeUndefined();
    await jest.advanceTimersByTimeAsync(1);

    expect(served).toEqual({ heroTitle: "Villa", ctaLabel: "Book" });
    expect(WEBSITE_PLAN_READ_TIMEOUT_MS).toBeLessThanOrEqual(5000);
  });
});
