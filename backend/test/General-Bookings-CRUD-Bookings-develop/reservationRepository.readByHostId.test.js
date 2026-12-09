import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const mockGetPropertiesFromHostId = jest.fn();
jest.mock("../../functions/General-Bookings-CRUD-Bookings-develop/data/lambdaRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ getPropertiesFromHostId: mockGetPropertiesFromHostId })),
}));

const Database = require("database").default;
const ReservationRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/reservationRepository.js").default;

const bookingQuery = (rows) => {
  const builder = {};
  ["leftJoinAndMapMany", "where", "andWhere"].forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  builder.getMany = jest.fn(async () => rows);
  return builder;
};

const listing = (index) => ({
  id: `property-${index}`,
  title: `Listing ${index}`,
  rate: 100 + index,
  city: "Amsterdam",
  country: "Netherlands",
  rules: [{ rule: "PetsAllowed", value: false }],
});

const useBookings = (rows) => {
  const builders = [];
  Database.getInstance.mockResolvedValue({
    getRepository: jest.fn(() => ({
      createQueryBuilder: jest.fn(() => {
        const builder = bookingQuery(rows);
        builders.push(builder);
        return builder;
      }),
    })),
  });
  return builders;
};

describe("ReservationRepository.readByHostId", () => {
  beforeEach(() => {
    mockGetPropertiesFromHostId.mockReset();
  });

  it("reads the bookings of every listing in one query, also beyond twelve listings", async () => {
    const properties = Array.from({ length: 14 }, (_, index) => listing(index + 1));
    mockGetPropertiesFromHostId.mockResolvedValue(properties);
    const builders = useBookings([]);

    await new ReservationRepository().readByHostId("host-1");

    expect(builders).toHaveLength(1);
    expect(builders[0].where).toHaveBeenCalledWith("booking.property_id IN (:...propertyIds)", {
      propertyIds: properties.map((property) => property.id),
    });
  });

  it("reads only bookings made for this host, also on a listing that changed hands", async () => {
    mockGetPropertiesFromHostId.mockResolvedValue([listing(1)]);
    const builders = useBookings([]);

    await new ReservationRepository().readByHostId("host-1");

    expect(builders[0].andWhere).toHaveBeenCalledWith("booking.hostid = :hostId", { hostId: "host-1" });
  });

  it("puts each booking under its own listing and keeps the response shape of the reservations page", async () => {
    mockGetPropertiesFromHostId.mockResolvedValue([listing(1), listing(2), listing(13)]);
    const joinedRule = { property_id: "property-13", rule: "SmokingAllowed", value: true };
    useBookings([
      { id: "booking-a", property_id: "property-13", status: "Paid", rules: [joinedRule] },
      { id: "booking-b", property_id: "property-1", status: "Inquiry", rules: [] },
      { id: "booking-c", property_id: "property-13", status: "Inquiry", rules: [joinedRule] },
    ]);

    const result = await new ReservationRepository().readByHostId("host-1");

    expect(result).toEqual({
      statusCode: 200,
      response: [
        {
          ...listing(1),
          res: { response: [{ id: "booking-b", property_id: "property-1", status: "Inquiry" }] },
        },
        { ...listing(2), res: { response: [] } },
        {
          ...listing(13),
          rules: [joinedRule],
          res: {
            response: [
              { id: "booking-a", property_id: "property-13", status: "Paid" },
              { id: "booking-c", property_id: "property-13", status: "Inquiry" },
            ],
          },
        },
      ],
    });
  });

  it("fails as a whole when the booking read fails, so the page never shows a partial list", async () => {
    mockGetPropertiesFromHostId.mockResolvedValue([listing(1)]);
    Database.getInstance.mockResolvedValue({
      getRepository: jest.fn(() => ({
        createQueryBuilder: jest.fn(() => {
          const builder = bookingQuery([]);
          builder.getMany = jest.fn(async () => {
            throw new Error("booking read failed");
          });
          return builder;
        }),
      })),
    });

    await expect(new ReservationRepository().readByHostId("host-1")).rejects.toThrow("booking read failed");
  });

  it("answers an empty list without a booking query for a host without listings", async () => {
    mockGetPropertiesFromHostId.mockResolvedValue([]);
    const builders = useBookings([]);

    await expect(new ReservationRepository().readByHostId("host-3")).resolves.toEqual({
      statusCode: 200,
      response: [],
    });
    expect(builders).toHaveLength(0);
  });
});
