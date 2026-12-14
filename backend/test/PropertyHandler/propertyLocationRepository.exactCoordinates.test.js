import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { PropertyLocationRepository } from "../../functions/PropertyHandler/data/repository/propertyLocationRepository.js";
import { EXACT_LOCATION_ROW } from "./support/publicLocation.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const buildDatabase = (row) => {
  const wheres = [];
  const builder = {
    where: (...args) => (wheres.push(args), builder),
    getOne: async () => row,
  };
  return { wheres, getRepository: jest.fn(() => ({ createQueryBuilder: () => builder })) };
};

const read = async (row) => {
  const database = buildDatabase(row);
  Database.getInstance.mockResolvedValue(database);
  const coordinates = await new PropertyLocationRepository().getExactCoordinatesById("property-1");
  return { coordinates, database };
};

describe("PropertyLocationRepository.getExactCoordinatesById", () => {
  beforeEach(() => jest.clearAllMocks());

  it("reads the stored point of that property without rounding it", async () => {
    const { coordinates, database } = await read(EXACT_LOCATION_ROW);

    expect(coordinates).toEqual({ latitude: -8.5069123, longitude: 115.2625987 });
    expect(database.wheres).toEqual([["property_id = :id", { id: "property-1" }]]);
  });

  it("gives null coordinates when the property has no location row", async () => {
    const { coordinates } = await read(null);

    expect(coordinates).toEqual({ latitude: null, longitude: null });
  });

  it("gives null coordinates when only one value is stored", async () => {
    const { coordinates } = await read({ ...EXACT_LOCATION_ROW, longitude: null });

    expect(coordinates).toEqual({ latitude: null, longitude: null });
  });
});
