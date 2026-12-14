import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { geocodeAddress } from "../../functions/PropertyHandler/util/geocoding.js";
import { PropertyLocationRepository } from "../../functions/PropertyHandler/data/repository/propertyLocationRepository.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));
jest.mock("../../functions/PropertyHandler/util/geocoding.js", () => ({
  geocodeAddress: jest.fn(),
}));

const PROPERTY_ID = "property-1";

// What the database holds: lower-case column names, the point of the old address.
const STORED_ROW = {
  property_id: PROPERTY_ID,
  street: "Patak Soi 2",
  housenumber: 11,
  housenumberextension: "",
  postalcode: "83100",
  city: "Phuket",
  country: "Thailand",
  latitude: "7.8804",
  longitude: "98.3923",
};

// What the host form sends.
const SAME_ADDRESS = {
  street: "Patak Soi 2",
  houseNumber: "11",
  houseNumberExtension: "",
  postalCode: "83100",
  city: "Phuket",
  country: "Thailand",
};

// A manager that answers reads with the stored row and records what an update sets.
const buildManager = (storedRow) => {
  const updates = [];
  const buildBuilder = () => {
    const builder = {
      update: () => builder,
      set: (values) => (updates.push(values), builder),
      where: () => builder,
      execute: async () => ({ affected: 1 }),
      getOne: async () => storedRow,
    };
    return builder;
  };
  return {
    updates,
    createQueryBuilder: jest.fn(buildBuilder),
    getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(buildBuilder) })),
  };
};

const updateWith = async (location, geocoded, storedRow = STORED_ROW) => {
  const manager = buildManager(storedRow);
  Database.getInstance.mockResolvedValue(manager);
  geocodeAddress.mockResolvedValue(geocoded);
  await new PropertyLocationRepository().updatePropertyLocationById(PROPERTY_ID, location);
  return manager.updates[0];
};

const NEW_POINT = { latitude: 7.95, longitude: 98.3 };

describe("PropertyLocationRepository.updatePropertyLocationById coordinates", () => {
  beforeEach(() => jest.clearAllMocks());

  it("clears the point when the address changed and geocoding found nothing", async () => {
    const set = await updateWith({ ...SAME_ADDRESS, city: "Kata" }, null);

    expect(set).toMatchObject({ city: "Kata", latitude: null, longitude: null });
  });

  it("keeps the point when the address is the same and geocoding found nothing", async () => {
    const set = await updateWith(SAME_ADDRESS, null);

    expect(set).not.toHaveProperty("latitude");
    expect(set).not.toHaveProperty("longitude");
  });

  it("stores the new point when the address changed and geocoding found one", async () => {
    const set = await updateWith({ ...SAME_ADDRESS, city: "Kata" }, NEW_POINT);

    expect(set).toMatchObject(NEW_POINT);
  });

  it("stores the geocoded point when the address is the same", async () => {
    const set = await updateWith(SAME_ADDRESS, NEW_POINT);

    expect(set).toMatchObject(NEW_POINT);
  });

  it.each([
    ["street", { street: "Patak Soi 4" }],
    ["house number", { houseNumber: "12" }],
    ["house number extension", { houseNumberExtension: "B" }],
    ["postal code", { postalCode: "83150" }],
    ["city", { city: "Kata" }],
    ["country", { country: "Laos" }],
  ])("treats a different %s as a changed address", async (_label, change) => {
    const set = await updateWith({ ...SAME_ADDRESS, ...change }, null);

    expect(set).toMatchObject({ latitude: null, longitude: null });
  });

  it.each([
    ["letter case", { city: "PHUKET" }],
    ["surrounding spaces", { street: "  Patak Soi 2 " }],
    ["a number sent as a number", { houseNumber: 11 }],
    ["a missing extension", { houseNumberExtension: undefined }],
  ])("does not treat %s as a changed address", async (_label, change) => {
    const set = await updateWith({ ...SAME_ADDRESS, ...change }, null);

    expect(set).not.toHaveProperty("latitude");
    expect(set).not.toHaveProperty("longitude");
  });

  it("clears the point when there is no stored row to compare with", async () => {
    const set = await updateWith(SAME_ADDRESS, null, null);

    expect(set).toMatchObject({ latitude: null, longitude: null });
  });
});
