import { describe, expect, it } from "@jest/globals";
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
