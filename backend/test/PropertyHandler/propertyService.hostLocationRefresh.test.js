import { describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { PropertyService } from "../../functions/PropertyHandler/business/service/propertyService.js";
import { PropertyLocationRepository } from "../../functions/PropertyHandler/data/repository/propertyLocationRepository.js";
import { geocodeAddress } from "../../functions/PropertyHandler/util/geocoding.js";
import { EXACT_LOCATION_ROW } from "./support/publicLocation.js";

jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
jest.mock("../../functions/PropertyHandler/util/geocoding.js", () => ({ geocodeAddress: jest.fn() }));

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
// without the update ever reaching the host route. The values are applied in execute(), as the database does:
// a repository that builds the update and never runs it must leave the row as it was.
const buildStatefulDatabase = () => {
  const row = { ...EXACT_LOCATION_ROW };
  let pendingValues = {};
  const builder = {
    where: () => builder,
    getOne: async () => row,
    update: () => builder,
    set: (values) => ((pendingValues = values), builder),
    execute: async () => {
      Object.assign(row, pendingValues);
      pendingValues = {};
      return { affected: 1 };
    },
  };
  const database = { getRepository: () => ({ createQueryBuilder: () => builder }), createQueryBuilder: () => builder };
  return { database, row };
};

// A real service and a real repository, so the clearing that keeps an old pin off the editor is not mocked.
const saveThenLoadAsHost = async (location, geocoded) => {
  const { database, row } = buildStatefulDatabase();
  Database.getInstance.mockResolvedValue(database);
  geocodeAddress.mockResolvedValue(geocoded);
  const service = new PropertyService();
  service.propertyLocationRepository = new PropertyLocationRepository();
  service.destinationMappingService = { mapPropertyLocationSafely: jest.fn(async () => {}) };
  service.getBasePropertyInfo = jest.fn(async () => ({ id: PROPERTY_ID, status: "ACTIVE" }));
  service.getFullPropertyAttributesWithFullLocation = async (id) => ({ location: await service.getFullLocation(id) });

  await service.updateLocation(PROPERTY_ID, location);
  return { location: (await service.getFullPropertyByIdAsHost(PROPERTY_ID)).location, storedRow: row };
};

describe("the point the owner route returns after an address save", () => {
  it("is null when the address changed and geocoding found nothing", async () => {
    const { location, storedRow } = await saveThenLoadAsHost({ ...SAME_ADDRESS, city: "Sayan" }, null);

    expect(location).toMatchObject({ city: "Sayan", latitude: null, longitude: null });
    expect(storedRow).toMatchObject({ city: "Sayan", latitude: null, longitude: null });
  });

  it("is the old exact point when the address is the same and geocoding found nothing", async () => {
    const { location, storedRow } = await saveThenLoadAsHost(SAME_ADDRESS, null);

    expect(location).toMatchObject(EXACT_POINT);
    expect(storedRow).toMatchObject({
      latitude: EXACT_LOCATION_ROW.latitude,
      longitude: EXACT_LOCATION_ROW.longitude,
    });
  });
});
