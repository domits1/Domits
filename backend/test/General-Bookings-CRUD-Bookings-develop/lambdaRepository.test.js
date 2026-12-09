import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const LambdaRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/lambdaRepository.js").default;

const recordingBuilder = (rows, calls, failure = null) => {
  const builder = {};
  ["select", "addSelect", "from", "where", "andWhere", "orderBy", "limit", "take"].forEach((method) => {
    builder[method] = jest.fn((...args) => {
      calls.push([method, ...args]);
      return builder;
    });
  });
  const read = async () => {
    if (failure) throw failure;
    return rows;
  };
  builder.getMany = jest.fn(read);
  builder.getRawMany = jest.fn(read);
  return builder;
};

const buildDatabase = ({ properties = [], pricing = [], locations = [], rules = [], failingPricing = null }) => {
  const calls = { property: [], pricing: [], location: [], rules: [] };
  const byTable = {
    Property: () => recordingBuilder(properties, calls.property),
    Property_Pricing: () => recordingBuilder(pricing, calls.pricing, failingPricing),
    Property_Location: () => recordingBuilder(locations, calls.location),
  };
  const client = {
    getRepository: jest.fn((entity) => ({
      createQueryBuilder: jest.fn(() => byTable[entity.options.name]()),
    })),
    createQueryBuilder: jest.fn(() => recordingBuilder(rules, calls.rules)),
  };
  Database.getInstance.mockResolvedValue(client);
  return calls;
};

const listing = (index, status = "ACTIVE") => ({ id: `property-${index}`, title: `Listing ${index}`, status });

describe("LambdaRepository.getPropertiesFromHostId", () => {
  beforeEach(() => {
    jest.spyOn(globalThis, "fetch").mockImplementation(async () => {
      throw new Error("the reservations read must not call the public property endpoint");
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns every listing of the host, also beyond twelve, without calling the public endpoint", async () => {
    const properties = Array.from({ length: 14 }, (_, index) => listing(index + 1));
    const calls = buildDatabase({ properties });

    const result = await new LambdaRepository().getPropertiesFromHostId("host-1");

    expect(result.map((property) => property.id)).toEqual(properties.map((property) => property.id));
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(calls.property).toContainEqual(["where", "property.hostid = :hostId", { hostId: "host-1" }]);
    expect(calls.property.map(([method]) => method)).not.toContain("limit");
    expect(calls.property.map(([method]) => method)).not.toContain("take");
  });

  it("keeps an inactive listing, so its reservations still show for the host", async () => {
    const calls = buildDatabase({ properties: [listing(1), listing(2, "INACTIVE")] });

    const result = await new LambdaRepository().getPropertiesFromHostId("host-1");

    expect(result.map((property) => property.id)).toEqual(["property-1", "property-2"]);
    expect(JSON.stringify(calls.property)).not.toMatch(/status/);
  });

  it("maps the rate, city, country and rules the reservations page uses", async () => {
    buildDatabase({
      properties: [listing(1), listing(2)],
      pricing: [{ property_id: "property-1", roomrate: 250 }],
      locations: [{ property_id: "property-1", city: "Amsterdam", country: "Netherlands" }],
      rules: [
        { property_id: "property-1", rule: "SmokingAllowed", value: "true" },
        { property_id: "property-1", rule: "PetsAllowed", value: false },
      ],
    });

    const result = await new LambdaRepository().getPropertiesFromHostId("host-1");

    expect(result).toEqual([
      {
        id: "property-1",
        title: "Listing 1",
        rate: 250,
        city: "Amsterdam",
        country: "Netherlands",
        rules: [
          { rule: "SmokingAllowed", value: true },
          { rule: "PetsAllowed", value: false },
        ],
      },
      { id: "property-2", title: "Listing 2", rate: null, city: null, country: null, rules: [] },
    ]);
  });

  it("fails as a whole when a later read fails, so the page never shows a partial list", async () => {
    buildDatabase({ properties: [listing(1)], failingPricing: new Error("pricing read failed") });

    await expect(new LambdaRepository().getPropertiesFromHostId("host-1")).rejects.toThrow("pricing read failed");
  });

  it("returns an empty list for a host without listings and reads nothing else", async () => {
    const calls = buildDatabase({ properties: [] });

    await expect(new LambdaRepository().getPropertiesFromHostId("host-3")).resolves.toEqual([]);
    expect(calls.pricing).toEqual([]);
    expect(calls.location).toEqual([]);
    expect(calls.rules).toEqual([]);
  });
});
