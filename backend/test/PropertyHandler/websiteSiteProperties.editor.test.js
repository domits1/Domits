import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Forbidden } from "../../functions/PropertyHandler/util/exception/Forbidden.js";
import { NotFoundException } from "../../functions/PropertyHandler/util/exception/NotFoundException.js";
import { WebsiteElitePageSettings } from "../../functions/PropertyHandler/business/service/websiteElitePageSettings.js";
import {
  EXISTING_DOMAIN,
  EXISTING_SITE,
  PAID_ELITE_ROW,
  buildExistingSiteController,
  buildRatePlanRepository,
  buildStoringDraftRepository,
  buildStoringSiteRepository,
  hostEvent,
  ratePlanRow,
  renderEvent,
} from "./support/existingSiteRender.js";

const HOST = EXISTING_SITE.hostId;
const MAIN = EXISTING_SITE.propertyId;
const OWN = "property-own-2";
const FOREIGN = "property-foreign";
const SITE_PAGES = { gallery: { enabled: true } };
const PUBLIC_LOCATION = { city: "Bergen", country: "Norway" };
const FULL_LOCATION = { ...PUBLIC_LOCATION, street: "Strandgata", houseNumber: "4", postalCode: "5013" };
const ownList = () => [
  { propertyId: MAIN, slug: " Villa-Main " },
  { propertyId: OWN, slug: "beach-house" },
];

const buildEditorFlow = ({ ratePlanRow: planRow = PAID_ELITE_ROW } = {}) => {
  const store = { draft: null, site: null };
  const owners = new Map([
    [MAIN, HOST],
    [OWN, HOST],
    [FOREIGN, "host-other"],
  ]);
  const listings = new Map([[OWN, { hostId: HOST, status: "ACTIVE", title: "Beach house" }]]);
  const ratePlanRepository = buildRatePlanRepository(planRow);
  const controller = buildExistingSiteController({ ratePlanRepository });
  controller.authManager = {
    authorizeGroupRequest: jest.fn(async () => HOST),
    authorizeOwnerRequest: jest.fn(async (_token, propertyId) => {
      if (!owners.has(propertyId)) throw new NotFoundException("Property not found.");
      if (owners.get(propertyId) !== HOST) throw new Forbidden("You must be the owner of the property to access it.");
      return HOST;
    }),
  };
  controller.directBookingWebsiteDraftRepository = buildStoringDraftRepository(store);
  const propertyStates = {
    has: (propertyId) => owners.has(propertyId),
    get: (propertyId) => ({ status: "ACTIVE", ...listings.get(propertyId), hostId: owners.get(propertyId) }),
  };
  controller.directBookingWebsiteSiteRepository = buildStoringSiteRepository(store, { propertyStates });
  controller.directBookingWebsiteDomainRepository.getFallbackDomainBySiteId = jest.fn(async () => null);
  controller.directBookingWebsiteDomainRepository.ensureDomain = jest.fn(async () => EXISTING_DOMAIN);
  const listingDetails = (propertyId, location) => ({
    property: { id: propertyId, ...listings.get(propertyId) },
    images: [{ key: `${propertyId}.jpg` }],
    location,
  });
  controller.propertyService.getFullPropertyAttributesWithFullLocation = jest.fn(async (propertyId) =>
    listings.has(propertyId) ? listingDetails(propertyId, FULL_LOCATION) : EXISTING_SITE.publishedPropertySnapshot
  );
  controller.propertyService.getFullPropertyAttributes = jest.fn(async (propertyId) =>
    listings.has(propertyId) ? listingDetails(propertyId, PUBLIC_LOCATION) : null
  );

  const save = (contentOverrides) =>
    controller.upsertWebsiteDraft(
      hostEvent({
        propertyId: MAIN,
        templateKey: EXISTING_SITE.templateKey,
        status: "PREVIEW",
        contentOverrides,
        themeOverrides: {},
        publishedContentOverrides: contentOverrides,
        publishedThemeOverrides: {},
      })
    );
  const publish = () => controller.publishWebsiteSite(hostEvent({ propertyId: MAIN }));
  const render = () => controller.getPublicWebsiteRenderModel(renderEvent({ domain: EXISTING_DOMAIN.domain }));

  const loadedListings = () => ({
    withAddress: controller.propertyService.getFullPropertyAttributesWithFullLocation.mock.calls.map(([id]) => id),
    withoutAddress: controller.propertyService.getFullPropertyAttributes.mock.calls.map(([id]) => id),
  });

  const checkedIds = () => [
    ...controller.authManager.authorizeOwnerRequest.mock.calls.map(([, id]) => id),
    ...controller.directBookingWebsiteSiteRepository.getSitePropertyStates.mock.calls.flatMap(([ids]) => ids),
  ];

  return { controller, store, owners, listings, save, publish, render, loadedListings, checkedIds };
};

const servedOverrides = (response) => JSON.parse(response.body).contentOverrides;

beforeEach(() => {
  jest.spyOn(Date, "now").mockReturnValue(EXISTING_SITE.publishedAt);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("saving the properties of a website", () => {
  it("stores a list of the host's own properties, cleaned, after checking every one", async () => {
    const flow = buildEditorFlow();

    const saved = await flow.save({ heroTitle: "Villa", siteProperties: ownList() });

    expect(saved.statusCode).toBe(200);
    const cleaned = [
      { propertyId: MAIN, slug: "villa-main" },
      { propertyId: OWN, slug: "beach-house" },
    ];
    expect(flow.store.draft.contentOverrides.siteProperties).toEqual(cleaned);
    expect(flow.store.draft.publishedContentOverrides.siteProperties).toEqual(cleaned);
    expect(flow.controller.authManager.authorizeOwnerRequest.mock.calls).toEqual([["host-token", MAIN]]);
    expect(flow.checkedIds()).toEqual([MAIN, OWN]);
  });

  it("checks every new property of a list in one read instead of one sign-in check each", async () => {
    const flow = buildEditorFlow();
    const others = Array.from({ length: 11 }, (_, index) => `property-own-${index + 10}`);
    others.forEach((propertyId) => flow.owners.set(propertyId, HOST));
    const list = [{ propertyId: MAIN, slug: "main" }, ...others.map((propertyId) => ({ propertyId, slug: propertyId }))];

    const saved = await flow.save({ siteProperties: list });

    expect(saved.statusCode).toBe(200);
    expect(flow.controller.authManager.authorizeOwnerRequest.mock.calls).toEqual([["host-token", MAIN]]);
    expect(flow.controller.directBookingWebsiteSiteRepository.getSitePropertyStates.mock.calls).toEqual([[others]]);
  });

  it("publishes the checked content overrides when a later save sends no published overrides", async () => {
    const flow = buildEditorFlow();
    await flow.save({ siteProperties: ownList() });

    const saved = await flow.controller.upsertWebsiteDraft(
      hostEvent({ propertyId: MAIN, templateKey: EXISTING_SITE.templateKey, contentOverrides: { heroTitle: "Villa" } })
    );

    expect(saved.statusCode).toBe(200);
    expect(flow.store.draft.contentOverrides).toEqual({ heroTitle: "Villa" });
    expect(flow.store.draft.publishedContentOverrides).toEqual({ heroTitle: "Villa" });
  });

  it("refuses a property of another host and stores nothing", async () => {
    const flow = buildEditorFlow();

    const saved = await flow.save({ siteProperties: [...ownList(), { propertyId: FOREIGN, slug: "not-mine" }] });

    expect(saved.statusCode).toBe(403);
    expect(flow.controller.directBookingWebsiteDraftRepository.upsertDraft).not.toHaveBeenCalled();
    expect(flow.store.draft).toBeNull();
  });

  it("refuses a property that does not exist with a clear message and stores nothing", async () => {
    const flow = buildEditorFlow();

    const saved = await flow.save({ siteProperties: [...ownList(), { propertyId: "property-gone", slug: "gone" }] });

    expect(saved.statusCode).toBe(400);
    expect(JSON.parse(saved.body).message).toBe("siteProperties lists a property that does not exist.");
    expect(flow.store.draft).toBeNull();
  });

  it("refuses a property that was on the site, was deleted, and is sent again as new", async () => {
    const flow = buildEditorFlow();
    await flow.save({ siteProperties: ownList() });
    flow.owners.delete(OWN);
    flow.listings.delete(OWN);
    await flow.save({ siteProperties: [{ propertyId: MAIN, slug: "main" }] });

    const saved = await flow.save({ siteProperties: ownList() });

    expect(saved.statusCode).toBe(400);
    expect(JSON.parse(saved.body).message).toBe("siteProperties lists a property that does not exist.");
    expect(flow.controller.directBookingWebsiteDraftRepository.upsertDraft).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["another host's property first", [FOREIGN, "property-gone"], 403],
    ["a missing property first", ["property-gone", FOREIGN], 400],
  ])("answers for the first refused property in the list with %s", async (_label, refusedIds, statusCode) => {
    const flow = buildEditorFlow();
    const refused = refusedIds.map((propertyId, index) => ({ propertyId, slug: `refused-${index}` }));

    const saved = await flow.save({ siteProperties: [...ownList(), ...refused] });

    expect(saved.statusCode).toBe(statusCode);
    expect(flow.checkedIds()).toEqual([MAIN, OWN, ...refusedIds]);
    expect(flow.store.draft).toBeNull();
  });

  it("checks a property that is only in the live overrides", async () => {
    const flow = buildEditorFlow();

    const saved = await flow.controller.upsertWebsiteDraft(
      hostEvent({
        propertyId: MAIN,
        templateKey: EXISTING_SITE.templateKey,
        contentOverrides: {},
        publishedContentOverrides: { siteProperties: [{ propertyId: MAIN, slug: "main" }, { propertyId: FOREIGN, slug: "x" }] },
      })
    );

    expect(saved.statusCode).toBe(403);
    expect(flow.store.draft).toBeNull();
  });

  it.each([
    ["not an array", { siteProperties: "property-own-2" }],
    ["a list without the main property", { siteProperties: [{ propertyId: OWN, slug: "beach-house" }] }],
    ["a slug used twice", { siteProperties: [{ propertyId: MAIN, slug: "same" }, { propertyId: OWN, slug: "same" }] }],
    ["a slug that is not a path segment", { siteProperties: [{ propertyId: MAIN, slug: "../main" }] }],
  ])("refuses %s with a 400 and stores nothing", async (_label, contentOverrides) => {
    const flow = buildEditorFlow();

    const saved = await flow.save(contentOverrides);

    expect(saved.statusCode).toBe(400);
    expect(JSON.parse(saved.body).message).toMatch(/^siteProperties /);
    expect(flow.checkedIds()).toEqual([]);
    expect(flow.store.draft).toBeNull();
  });

  it("saves overrides without a list as before, checking only the main property", async () => {
    const flow = buildEditorFlow();

    const saved = await flow.save({ heroTitle: "Villa", sitePages: SITE_PAGES });

    expect(saved.statusCode).toBe(200);
    expect(flow.store.draft.contentOverrides).toEqual({ heroTitle: "Villa", sitePages: SITE_PAGES });
    expect(flow.checkedIds()).toEqual([MAIN]);
  });
});

describe("saving a list that the stored draft already holds", () => {
  const OWN_3 = "property-own-3";
  const storedList = [
    { propertyId: MAIN, slug: "villa-main" },
    { propertyId: OWN, slug: "beach-house" },
  ];
  const checkedIds = (flow) => flow.checkedIds();
  const saveDraft = (flow, body) =>
    flow.controller.upsertWebsiteDraft(
      hostEvent({ propertyId: MAIN, templateKey: EXISTING_SITE.templateKey, ...body })
    );
  const flowWithStoredList = async (options) => {
    const flow = buildEditorFlow(options);
    await flow.save({ siteProperties: ownList() });
    flow.controller.authManager.authorizeOwnerRequest.mockClear();
    flow.controller.directBookingWebsiteSiteRepository.getSitePropertyStates.mockClear();
    return flow;
  };

  it.each([
    ["no longer exists", (owners) => owners.delete(OWN)],
    ["belongs to another host now", (owners) => owners.set(OWN, "host-other")],
  ])("keeps a stored property that %s without checking it, for a host without the plan", async (_label, change) => {
    const flow = await flowWithStoredList({ ratePlanRow: ratePlanRow() });
    change(flow.owners);

    const saved = await flow.save({ heroTitle: "Villa", siteProperties: storedList });

    expect(saved.statusCode).toBe(200);
    expect(flow.store.draft.contentOverrides).toEqual({ heroTitle: "Villa", siteProperties: storedList });
    expect(checkedIds(flow)).toEqual([MAIN]);
    expect(flow.controller.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId).toHaveBeenLastCalledWith(
      MAIN,
      HOST
    );
  });

  it("checks only the properties the stored draft does not hold yet, also when a stored slug changes", async () => {
    const flow = await flowWithStoredList();
    flow.owners.set(OWN_3, HOST);
    const nextList = [
      storedList[0],
      { propertyId: OWN, slug: "beach-house-two" },
      { propertyId: OWN_3, slug: "garden" },
    ];

    const saved = await flow.save({ siteProperties: nextList });

    expect(saved.statusCode).toBe(200);
    expect(flow.store.draft.contentOverrides.siteProperties).toEqual(nextList);
    expect(checkedIds(flow)).toEqual([MAIN, OWN_3]);
  });

  it("refuses a new property of another host next to stored ones and keeps the stored draft", async () => {
    const flow = await flowWithStoredList();

    const saved = await flow.save({ siteProperties: [...storedList, { propertyId: FOREIGN, slug: "not-mine" }] });

    expect(saved.statusCode).toBe(403);
    expect(checkedIds(flow)).toEqual([MAIN, FOREIGN]);
    expect(flow.controller.directBookingWebsiteDraftRepository.upsertDraft).toHaveBeenCalledTimes(1);
    expect(flow.store.draft.contentOverrides.siteProperties).toEqual(storedList);
  });

  it("checks a property again once the stored draft no longer holds it, as when an older tab sends it back", async () => {
    const flow = await flowWithStoredList();
    await flow.save({ siteProperties: [storedList[0]] });
    flow.owners.set(OWN, "host-other");

    const saved = await flow.save({ siteProperties: storedList });

    expect(saved.statusCode).toBe(403);
    expect(checkedIds(flow)).toEqual([MAIN, MAIN, OWN]);
    expect(flow.store.draft.contentOverrides.siteProperties).toEqual([storedList[0]]);
  });

  it.each([
    ["the stored live list holds, when the draft goes back to the live version", [storedList[0]], storedList, false],
    ["the stored working list holds, when the live site is updated from it", storedList, [storedList[0]], true],
  ])("keeps a property that only %s", async (_label, workingList, liveList, sendsLiveList) => {
    const flow = await flowWithStoredList({ ratePlanRow: ratePlanRow() });
    await saveDraft(flow, {
      contentOverrides: { siteProperties: workingList },
      publishedContentOverrides: { siteProperties: liveList },
    });
    flow.owners.delete(OWN);
    const body = { siteProperties: storedList };

    const saved = await saveDraft(flow, {
      contentOverrides: body,
      publishedContentOverrides: sendsLiveList ? body : undefined,
    });

    expect(saved.statusCode).toBe(200);
    expect(flow.store.draft.contentOverrides.siteProperties).toEqual(storedList);
    expect(checkedIds(flow)).toEqual([MAIN, MAIN]);
  });

  it("does not trust the list of a draft row of another host", async () => {
    const flow = buildEditorFlow();
    const list = [storedList[0], { propertyId: FOREIGN, slug: "not-mine" }];
    flow.store.draft = {
      id: "draft-1",
      propertyId: MAIN,
      hostId: "host-before",
      contentOverrides: { siteProperties: list },
      publishedContentOverrides: { siteProperties: list },
    };

    const saved = await flow.save({ siteProperties: list });

    expect(saved.statusCode).toBe(403);
    expect(checkedIds(flow)).toEqual([MAIN, FOREIGN]);
    expect(flow.store.draft.hostId).toBe("host-before");
  });

  it("still applies the list rules to the stored properties", async () => {
    const flow = await flowWithStoredList();

    const saved = await flow.save({ siteProperties: storedList.map((entry) => ({ ...entry, slug: "same" })) });

    expect(saved.statusCode).toBe(400);
    expect(JSON.parse(saved.body).message).toBe("siteProperties must not list a property or a slug twice.");
    expect(flow.store.draft.contentOverrides.siteProperties).toEqual(storedList);
  });
});

describe("publishing the properties of a website", () => {
  it("publishes the checked list", async () => {
    const flow = buildEditorFlow();
    await flow.save({ siteProperties: ownList() });

    const published = await flow.publish();

    expect(published.statusCode).toBe(200);
    expect(flow.controller.directBookingWebsiteSiteRepository.getSitePropertyStates).toHaveBeenCalledWith([OWN]);
    expect(flow.store.site.publishedContentOverrides.siteProperties).toEqual([
      { propertyId: MAIN, slug: "villa-main" },
      { propertyId: OWN, slug: "beach-house" },
    ]);
  });

  it("refuses to publish once a listed property belongs to another host, and publishes nothing", async () => {
    const flow = buildEditorFlow();
    await flow.save({ siteProperties: ownList() });
    flow.owners.set(OWN, "host-other");

    const published = await flow.publish();

    expect(published.statusCode).toBe(403);
    expect(flow.controller.directBookingWebsiteSiteRepository.upsertSiteWithStaticPageOutbox).not.toHaveBeenCalled();
    expect(flow.store.site).toBeNull();
  });
});

describe("publishing the properties of a website for a host without the plan", () => {
  it("publishes as before, without checking or snapshotting the list it does not serve", async () => {
    const flow = buildEditorFlow({ ratePlanRow: ratePlanRow() });
    await flow.save({ siteProperties: ownList() });
    flow.owners.set(OWN, "host-other");
    flow.listings.set(OWN, { ...flow.listings.get(OWN), status: "INACTIVE" });

    const published = await flow.publish();

    expect(published.statusCode).toBe(200);
    expect(flow.store.sitePropertySnapshots).toBeUndefined();
    expect(flow.loadedListings().withoutAddress).toEqual([]);
  });

  it("publishes the rest of the site and leaves the property snapshots alone when the plan cannot be read", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ heroTitle: "Villa", siteProperties: ownList() });
    await flow.publish();
    flow.listings.set(OWN, { ...flow.listings.get(OWN), title: "Beach house, renovated" });
    await flow.save({ heroTitle: "Villa by the sea", siteProperties: ownList() });
    jest
      .spyOn(flow.controller.directBookingWebsiteRatePlanService, "getCurrentEntitlements")
      .mockRejectedValue(new Error("connection timed out"));

    const published = await flow.publish();

    expect(published.statusCode).toBe(200);
    expect(flow.store.site.publishedContentOverrides.heroTitle).toBe("Villa by the sea");
    expect(flow.store.sitePropertySnapshots.map(({ propertySnapshot }) => propertySnapshot.property.title)).toEqual([
      "Beach house",
    ]);
    expect(flow.loadedListings().withoutAddress).toEqual([OWN]);
    expect(consoleError).toHaveBeenCalled();
  });
});

describe("serving the properties of a live website", () => {
  const servedTitles = (response) =>
    (JSON.parse(response.body).siteProperties ?? []).map(({ propertyId, propertySnapshot }) => [
      propertyId,
      propertySnapshot?.property?.title ?? null,
    ]);

  it("serves the snapshots taken at publish next to the overrides, without loading a listing at render", async () => {
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ heroTitle: "Villa", siteProperties: ownList() });
    await flow.publish();
    const loadedAtPublish = flow.loadedListings();

    const rendered = await flow.render();
    const body = JSON.parse(rendered.body);

    expect(loadedAtPublish).toEqual({ withAddress: [MAIN], withoutAddress: [OWN] });
    expect(flow.loadedListings()).toEqual(loadedAtPublish);
    expect(rendered.statusCode).toBe(200);
    expect(body.contentOverrides).toEqual({ heroTitle: "Villa" });
    expect(body.siteProperties).toEqual([
      { propertyId: MAIN, slug: "villa-main", isMainProperty: true },
      {
        propertyId: OWN,
        slug: "beach-house",
        isMainProperty: false,
        propertySnapshot: {
          property: { id: OWN, status: "ACTIVE", title: "Beach house" },
          images: [{ key: `${OWN}.jpg` }],
          location: PUBLIC_LOCATION,
        },
      },
    ]);
  });

  it("keeps serving the published version of a property edited after publish, until the next publish", async () => {
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ siteProperties: ownList() });
    await flow.publish();
    flow.listings.set(OWN, { ...flow.listings.get(OWN), title: "Beach house, renovated" });

    expect(servedTitles(await flow.render())).toEqual([[MAIN, null], [OWN, "Beach house"]]);

    await flow.publish();

    expect(servedTitles(await flow.render())).toEqual([[MAIN, null], [OWN, "Beach house, renovated"]]);
  });

  it("stops serving the properties when the host loses the plan after publish, without a new publish", async () => {
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ siteProperties: ownList() });
    await flow.publish();
    jest
      .spyOn(flow.controller.directBookingWebsiteRatePlanService, "getCurrentEntitlements")
      .mockResolvedValue({ entitlements: ["website.unlimited_pages"] });

    const rendered = await flow.render();

    expect(rendered.statusCode).toBe(200);
    expect(flow.store.sitePropertySnapshots).toHaveLength(1);
    expect(JSON.parse(rendered.body)).not.toHaveProperty("siteProperties");
    expect(JSON.parse(rendered.body)).not.toHaveProperty("mainPropertySlug");
  });

  it("stops serving a property deactivated after publish, and the site falls back to one property", async () => {
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ siteProperties: ownList() });
    await flow.publish();
    flow.listings.set(OWN, { ...flow.listings.get(OWN), status: "INACTIVE" });

    const rendered = await flow.render();

    expect(rendered.statusCode).toBe(200);
    expect(JSON.parse(rendered.body)).not.toHaveProperty("siteProperties");
    expect(JSON.parse(rendered.body)).toMatchObject({ allowsEliteSiteFeatures: true, mainPropertySlug: "villa-main" });
  });

  it("refuses to publish while a listed property is not active, and keeps the last published version", async () => {
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ siteProperties: ownList() });
    await flow.publish();
    flow.listings.set(OWN, { ...flow.listings.get(OWN), status: "INACTIVE", title: "Closed" });

    const published = await flow.publish();

    expect(published.statusCode).toBe(400);
    expect(JSON.parse(published.body).code).toBe("site_property_not_active");
    expect(flow.store.sitePropertySnapshots.map(({ propertySnapshot }) => propertySnapshot.property.title)).toEqual([
      "Beach house",
    ]);
  });

  it("replaces the snapshots when the host removes a property and publishes again", async () => {
    const flow = buildEditorFlow({ ratePlanRow: PAID_ELITE_ROW });
    await flow.save({ siteProperties: ownList() });
    await flow.publish();

    await flow.save({ siteProperties: [{ propertyId: MAIN, slug: "villa-main" }] });
    await flow.publish();

    expect(flow.store.sitePropertySnapshots).toEqual([]);
    expect(JSON.parse((await flow.render()).body)).not.toHaveProperty("siteProperties");
  });

  it("leaves the list out for an Essentials host and keeps every other override", async () => {
    const flow = buildEditorFlow({ ratePlanRow: ratePlanRow() });
    await flow.save({ heroTitle: "Villa", siteProperties: ownList() });
    await flow.publish();

    const rendered = await flow.render();

    expect(rendered.statusCode).toBe(200);
    expect(servedOverrides(rendered)).toEqual({ heroTitle: "Villa" });
    expect(JSON.parse(rendered.body)).not.toHaveProperty("siteProperties");
    expect(JSON.parse(rendered.body)).not.toHaveProperty("mainPropertySlug");
  });
});

describe("serving the property list next to page settings", () => {
  const settingsWithEntitlements = (entitlements) =>
    new WebsiteElitePageSettings({ getCurrentEntitlements: jest.fn(async () => ({ entitlements })) });
  const overrides = () => ({ heroTitle: "Villa", sitePages: SITE_PAGES, siteProperties: ownList() });

  it.each([
    [["website.unlimited_pages", "website.multi_property"], ["heroTitle", "sitePages", "siteProperties"], true],
    [["website.unlimited_pages"], ["heroTitle", "sitePages"], false],
    [["website.multi_property"], ["heroTitle", "siteProperties"], false],
    [[], ["heroTitle"], false],
  ])("keeps only what the entitlements %p allow", async (entitlements, keys, allowsEliteSiteFeatures) => {
    const served = await settingsWithEntitlements(entitlements).servePublicSiteSettings({
      hostId: HOST,
      overrides: overrides(),
    });

    expect(Object.keys(served.overrides)).toEqual(keys);
    expect(served.allowsEliteSiteFeatures).toBe(allowsEliteSiteFeatures);
  });

  it("drops the list from both overrides of a draft preview for a host without the entitlement", async () => {
    const draft = { hostId: HOST, contentOverrides: overrides(), publishedContentOverrides: { siteProperties: ownList() } };

    const served = await settingsWithEntitlements(["website.unlimited_pages"]).servePageSettingsOnDraft(draft);

    expect(served.contentOverrides).toEqual({ heroTitle: "Villa", sitePages: SITE_PAGES });
    expect(served.publishedContentOverrides).toEqual({});
    expect(draft.contentOverrides.siteProperties).toHaveLength(2);
  });

  it("drops the list and logs once when the plan cannot be read", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const settings = new WebsiteElitePageSettings({
      getCurrentEntitlements: jest.fn(async () => {
        throw new Error("connection timed out");
      }),
    });

    const served = await settings.servePublicSiteSettings({ hostId: HOST, overrides: overrides() });

    expect(served).toEqual({ overrides: { heroTitle: "Villa" }, allowsEliteSiteFeatures: false });
    expect(consoleError).toHaveBeenCalledTimes(1);
  });
});
