import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { PropertyService } from "../../functions/PropertyHandler/business/service/propertyService.js";
import { PropertyLocationRepository } from "../../functions/PropertyHandler/data/repository/propertyLocationRepository.js";
import { geocodeAddress } from "../../functions/PropertyHandler/util/geocoding.js";
import { EXACT_LOCATION_ROW } from "./support/publicLocation.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));
jest.mock("../../functions/PropertyHandler/util/geocoding.js", () => ({
  geocodeAddress: jest.fn(),
}));

const PROPERTY_ID = "property-1";
const EXACT_POINT = { latitude: -8.5069123, longitude: 115.2625987 };
// The stored address of EXACT_LOCATION_ROW, as the controller hands it to the service (house number parsed).
const SAME_ADDRESS = {
  street: "Jalan Raya Sayan",
  houseNumber: 17,
  houseNumberExtension: "B",
  postalCode: "80571",
  city: "Ubud",
  country: "Indonesia",
};

// One stored row that an update changes and every later read sees. A fixed row would let the test pass
// without the update ever reaching the host route.
const buildStatefulDatabase = () => {
  const row = { ...EXACT_LOCATION_ROW };
  const builder = {
    where: () => builder,
    select: () => builder,
    getOne: async () => row,
    update: () => builder,
    set: (values) => (Object.assign(row, values), builder),
    execute: async () => ({ affected: 1 }),
  };
  return { getRepository: () => ({ createQueryBuilder: () => builder }), createQueryBuilder: () => builder };
};

// A real service and a real repository, so the clearing that keeps an old pin off the editor is not mocked.
const saveThenLoadAsHost = async (location, geocoded) => {
  Database.getInstance.mockResolvedValue(buildStatefulDatabase());
  geocodeAddress.mockResolvedValue(geocoded);
  const service = new PropertyService();
  service.propertyLocationRepository = new PropertyLocationRepository();
  service.destinationMappingService = { mapPropertyLocationSafely: jest.fn(async () => {}) };
  service.getBasePropertyInfo = jest.fn(async () => ({ id: PROPERTY_ID, status: "ACTIVE" }));
  service.getFullPropertyAttributesWithFullLocation = jest.fn(async () => ({
    location: await service.getFullLocation(PROPERTY_ID),
  }));

  await service.updateLocation(PROPERTY_ID, location);
  return (await service.getFullPropertyByIdAsHost(PROPERTY_ID)).location;
};

describe("the point the owner route returns after an address save", () => {
  beforeEach(() => jest.clearAllMocks());

  it("is null when the address changed and geocoding found nothing", async () => {
    const location = await saveThenLoadAsHost({ ...SAME_ADDRESS, city: "Sayan" }, null);

    expect(location).toMatchObject({ city: "Sayan", latitude: null, longitude: null });
  });

  it("is the old exact point when the address is the same and geocoding found nothing", async () => {
    const location = await saveThenLoadAsHost(SAME_ADDRESS, null);

    expect(location).toMatchObject(EXACT_POINT);
  });
});
