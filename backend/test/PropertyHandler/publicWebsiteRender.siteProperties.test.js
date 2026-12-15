import { afterEach, describe, expect, it, jest } from "@jest/globals";
import {
  EXISTING_DOMAIN,
  EXISTING_SITE,
  PAID_ELITE_ROW,
  buildExistingSiteController,
  buildRatePlanRepository,
  buildStoringSiteRepository,
  renderEvent,
} from "./support/existingSiteRender.js";

const HOST = EXISTING_SITE.hostId;
const MAIN = EXISTING_SITE.propertyId;
const LOCATION = { city: "Bergen", country: "Norway" };
const OTHERS = [
  ["property-beach", "beach-house", "Beach house"],
  ["property-barn", "old-barn", "Old barn"],
];

const fullSnapshot = (propertyId, title) => ({
  property: { id: propertyId, title, description: `${title} by the sea`, status: "ACTIVE" },
  images: [{ key: `${propertyId}-1.jpg` }, { key: `${propertyId}-2.jpg` }],
  location: LOCATION,
  generalDetails: [
    { detail: "Guests", value: 4 },
    { detail: " bedrooms ", value: 2 },
    { detail: "Bathrooms", value: 1 },
  ],
  amenities: [{ amenityId: "wifi" }],
  rules: [{ rule: "SmokingAllowed", value: false }],
  checkIn: { checkIn: { from: "15:00" }, checkOut: { from: "10:00" } },
  pricing: { roomRate: 120 },
});

const buildSite = ({ planRow = PAID_ELITE_ROW } = {}) => {
  const store = {
    site: {
      ...EXISTING_SITE,
      publishedContentOverrides: {
        ...EXISTING_SITE.publishedContentOverrides,
        siteProperties: [
          { propertyId: MAIN, slug: "villa-main" },
          ...OTHERS.map(([propertyId, slug]) => ({ propertyId, slug })),
        ],
      },
    },
    sitePropertySnapshots: OTHERS.map(([propertyId, , title]) => ({
      propertyId,
      propertySnapshot: fullSnapshot(propertyId, title),
    })),
  };
  const states = new Map(OTHERS.map(([propertyId]) => [propertyId, { hostId: HOST, status: "ACTIVE" }]));
  const controller = buildExistingSiteController({
    site: store.site,
    ratePlanRepository: buildRatePlanRepository(planRow),
  });
  controller.directBookingWebsiteSiteRepository = buildStoringSiteRepository(store, { propertyStates: states });
  return { controller, states };
};

const render = (controller, query = {}) =>
  controller.getPublicWebsiteRenderModel(renderEvent({ domain: EXISTING_DOMAIN.domain, ...query }));

const withoutSiteProperties = ({ siteProperties, ...rest }) => rest;

afterEach(() => {
  jest.restoreAllMocks();
});

describe("the properties a live Elite website sends to its home page", () => {
  it("sends every full snapshot when the page does not ask for cards, as before", async () => {
    const { controller } = buildSite();

    const body = JSON.parse((await render(controller)).body);

    expect(body.siteProperties).toEqual([
      { propertyId: MAIN, slug: "villa-main", isMainProperty: true },
      ...OTHERS.map(([propertyId, slug, title]) => ({
        propertyId,
        slug,
        isMainProperty: false,
        propertySnapshot: fullSnapshot(propertyId, title),
      })),
    ]);
  });

  it("sends only what a property card needs when the page asks for cards, and nothing else changes", async () => {
    const { controller } = buildSite();
    const full = JSON.parse((await render(controller)).body);

    const cards = JSON.parse((await render(controller, { siteProperties: "cards" })).body);

    expect(cards.siteProperties).toEqual([
      { propertyId: MAIN, slug: "villa-main", isMainProperty: true },
      ...OTHERS.map(([propertyId, slug, title]) => ({
        propertyId,
        slug,
        isMainProperty: false,
        isCard: true,
        propertySnapshot: {
          property: { id: propertyId, title },
          images: [{ key: `${propertyId}-1.jpg` }],
          location: LOCATION,
          generalDetails: [
            { detail: "Guests", value: 4 },
            { detail: " bedrooms ", value: 2 },
          ],
        },
      })),
    ]);
    expect(withoutSiteProperties(cards)).toEqual(withoutSiteProperties(full));
  });
});

const NOT_AVAILABLE = { code: "site_property_not_found", message: "This property is not available." };

describe("the full snapshot of one property of a live Elite website", () => {
  it("sends the full snapshot of the asked property only, and counts no extra site visit", async () => {
    const { controller } = buildSite();

    const response = await render(controller, { siteProperties: "cards", siteProperty: "old-barn" });

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({
      siteProperty: {
        propertyId: "property-barn",
        slug: "old-barn",
        propertySnapshot: fullSnapshot("property-barn", "Old barn"),
      },
    });
    expect(controller.directBookingWebsiteEventRepository.recordEvent).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown slug", "no-such-villa", () => {}],
    ["the main property, whose full snapshot the page has", "villa-main", () => {}],
    [
      "a property of another host",
      "old-barn",
      (states) => states.set("property-barn", { hostId: "host-other", status: "ACTIVE" }),
    ],
    [
      "a property that is no longer active",
      "old-barn",
      (states) => states.set("property-barn", { hostId: HOST, status: "ARCHIVED" }),
    ],
  ])("answers %s as not available, without any listing data", async (_label, slug, change) => {
    const { controller, states } = buildSite();
    change(states);

    const response = await render(controller, { siteProperties: "cards", siteProperty: slug });

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toEqual(NOT_AVAILABLE);
  });

  it("answers not available when the host's plan no longer serves other properties", async () => {
    const { controller } = buildSite({ planRow: null });

    const response = await render(controller, { siteProperties: "cards", siteProperty: "old-barn" });

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toEqual(NOT_AVAILABLE);
  });

  it("answers a failed read with a server error the page retries, never as not available", async () => {
    const { controller } = buildSite();
    controller.directBookingWebsiteSiteRepository.getPublishedSitePropertySnapshots = async () => {
      throw new Error("read failed");
    };
    jest.spyOn(console, "error").mockImplementation(() => {});

    const response = await render(controller, { siteProperties: "cards", siteProperty: "old-barn" });

    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body).siteProperty).toBeUndefined();
    expect(JSON.parse(response.body).code).toBeUndefined();
  });

  it("answers a website that is not live as not found, as every render does", async () => {
    const { controller } = buildSite();
    controller.directBookingWebsiteSiteRepository.getSiteById = async () => ({ ...EXISTING_SITE, status: "DRAFT" });

    const response = await render(controller, { siteProperties: "cards", siteProperty: "old-barn" });

    expect(response.statusCode).toBe(404);
    expect(JSON.parse(response.body)).toEqual({ message: "Published website not found." });
  });
});
