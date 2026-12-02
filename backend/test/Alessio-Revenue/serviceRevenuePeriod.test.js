import { jest } from "@jest/globals";

jest.mock("stripe", () => {
  return jest.fn().mockImplementation(() => ({}));
});

import { Service } from "../../functions/Alessio-Revenue/business/service/service.js";

const buildService = () => {
  const service = new Service();

  service.authManager = {
    authenticateUser: jest.fn().mockResolvedValue({ sub: "host-1" }),
  };
  service.paymentsService = {
    getTotalHostRevenue: jest.fn().mockResolvedValue({ totalRevenue: 1000 }),
  };
  service.repository = {
    getBookedNights: jest.fn().mockResolvedValue({ bookedNights: 10 }),
    getAvailableNights: jest.fn().mockResolvedValue({ availableNights: 20 }),
    getProperties: jest.fn().mockResolvedValue({ propertyCount: 1 }),
    getAverageLengthOfStay: jest.fn().mockResolvedValue({ averageLengthOfStay: 2 }),
    createKpiSnapshot: jest.fn(),
  };

  return service;
};

const eventFor = (queryStringParameters) => ({
  headers: { Authorization: "token" },
  queryStringParameters,
});

describe("Service revenue period", () => {
  it("asks for the revenue of the same period the nights are counted over", async () => {
    const service = buildService();

    await service.getAllKpis(eventFor({ metric: "all", filterType: "monthly" }));

    const [, revenueStart, revenueEnd] = service.paymentsService.getTotalHostRevenue.mock.calls[0];
    const [, nightsStart, nightsEnd] = service.repository.getBookedNights.mock.calls[0];
    expect(revenueStart).toBeInstanceOf(Date);
    expect(revenueStart).toEqual(nightsStart);
    expect(revenueEnd).toEqual(nightsEnd);
  });

  it("passes no period when no filter is given, so the revenue covers all time", async () => {
    const service = buildService();

    await service.getAllKpis(eventFor({ metric: "all" }));

    const [, revenueStart, revenueEnd] = service.paymentsService.getTotalHostRevenue.mock.calls[0];
    expect(revenueStart).toBeNull();
    expect(revenueEnd).toBeNull();
  });
});
