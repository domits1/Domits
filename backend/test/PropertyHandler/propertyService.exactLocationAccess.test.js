import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { PropertyService } from "../../functions/PropertyHandler/business/service/propertyService.js";
import { PropertyLocationRepository } from "../../functions/PropertyHandler/data/repository/propertyLocationRepository.js";
import { EXACT_LOCATION_ROW } from "./support/publicLocation.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const PROPERTY_ID = "property-1";
// The digits of EXACT_LOCATION_ROW (-8.5069123, 115.2625987). The rounded public point is -8.51, 115.26.
const EXACT_DIGITS = ["8.5069", "115.2625"];
const EXACT_POINT = { latitude: -8.5069123, longitude: 115.2625987 };

// A database that answers every location read with one stored row.
const buildDatabase = (row) => {
  const builder = {
    where: () => builder,
    select: () => builder,
    getOne: async () => row,
  };
  return { getRepository: jest.fn(() => ({ createQueryBuilder: () => builder })) };
};

// A real service with a real location repository, so the mapping that decides what a route sees is not mocked.
// Everything that is not about the location is stubbed.
const buildService = (row = EXACT_LOCATION_ROW) => {
  Database.getInstance.mockResolvedValue(buildDatabase(row));
  const service = new PropertyService();
  service.propertyLocationRepository = new PropertyLocationRepository();
  service.bookingRepository = {
    getBookingById: jest.fn(async () => ({ status: "Paid", property_id: PROPERTY_ID })),
  };
  service.propertyRepository = {
    getLatestRejection: jest.fn(async () => null),
    getModerationEventsByPropertyId: jest.fn(async () => []),
  };
  service.getBasePropertyInfo = jest.fn(async () => ({ id: PROPERTY_ID, status: "ACTIVE" }));
  service.getAmenities = jest.fn(async () => []);
  service.getAvailability = jest.fn(async () => []);
  service.getAvailabilityRestrictions = jest.fn(async () => []);
  service.getCheckIn = jest.fn(async () => ({}));
  service.getGeneralDetails = jest.fn(async () => []);
  service.getImages = jest.fn(async () => []);
  service.getPricing = jest.fn(async () => ({}));
  service.getRules = jest.fn(async () => []);
  service.getPropertyType = jest.fn(async () => ({ property_type: "House" }));
  service.getPropertyTestStatus = jest.fn(async () => null);
  service.getCancellationPolicy = jest.fn(async () => null);
  service.getLateCheckin = jest.fn(async () => null);
  service.getHouseRules = jest.fn(async () => []);
  service.getCustomRules = jest.fn(async () => []);
  service.getPublicCalendarAvailability = jest.fn(async () => ({}));
  return service;
};

const ROUNDED_POINT = { latitude: -8.51, longitude: 115.26 };

// Every way a property leaves the service except the owner and co-host route. The public routes carry the
// rounded point. The routes with the full address carry no coordinates at all.
const NON_HOST_ROUTES = [
  ["the public listing", (service) => service.getFullActivePropertyById(PROPERTY_ID), ROUNDED_POINT],
  [
    "the website snapshot and the public attributes",
    (service) => service.getFullPropertyAttributes(PROPERTY_ID),
    ROUNDED_POINT,
  ],
  ["the website publish", (service) => service.getFullPropertyAttributesWithFullLocation(PROPERTY_ID), null],
  ["the guest with a booking", (service) => service.getFullPropertyByBookingId("booking-1"), null],
  ["the review queue", (service) => service.getFullPropertyForReview(PROPERTY_ID), null],
];

describe("who gets the exact stored point", () => {
  beforeEach(() => jest.clearAllMocks());

  it("gives the owner and co-host route the exact point, with every digit", async () => {
    const result = await buildService().getFullPropertyByIdAsHost(PROPERTY_ID);

    expect(result.location).toMatchObject(EXACT_POINT);
    expect(result.location).toMatchObject({ street: "Jalan Raya Sayan", city: "Ubud", country: "Indonesia" });
  });

  it.each([
    ["the point is not stored", { latitude: null, longitude: null }],
    ["only one value is stored", { latitude: "-8.5069123", longitude: null }],
    ["the stored point is outside the globe", { latitude: "95.5", longitude: "115.2625987" }],
  ])("gives the owner null coordinates when %s", async (_label, stored) => {
    const result = await buildService({ ...EXACT_LOCATION_ROW, ...stored }).getFullPropertyByIdAsHost(PROPERTY_ID);

    expect(result.location).toMatchObject({ latitude: null, longitude: null });
  });

  it("leaves the location empty when the property has no location row", async () => {
    const result = await buildService(null).getFullPropertyByIdAsHost(PROPERTY_ID);

    expect(result.location).toBeNull();
  });

  describe.each(NON_HOST_ROUTES)("%s", (_label, load, publicPoint) => {
    it("never contains the exact point", async () => {
      const serialized = JSON.stringify(await load(buildService()));

      EXACT_DIGITS.forEach((digits) => expect(serialized).not.toContain(digits));
    });

    it("has no coordinates beyond the rounded public ones", async () => {
      const { location } = await load(buildService());

      if (publicPoint) {
        expect(location).toMatchObject(publicPoint);
      } else {
        expect(location).not.toHaveProperty("latitude");
        expect(location).not.toHaveProperty("longitude");
      }
    });
  });
});
