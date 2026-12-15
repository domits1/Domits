import { jest } from "@jest/globals";

jest.mock("stripe", () => {
  return jest.fn().mockImplementation(() => ({}));
});

import { Service } from "../../functions/Alessio-Revenue/business/service/service.js";

const revenueOfJanuary = (totalRevenue) =>
  Array.from({ length: 12 }, (_, monthIndex) => ({ totalRevenue: monthIndex === 0 ? totalRevenue : 0 }));

const buildService = ({ totalRevenue = 1000, bookedByMonth = {}, availableByMonth = {} } = {}) => {
  const service = new Service();

  service.authManager = {
    authenticateUser: jest.fn().mockResolvedValue({ sub: "host-1" }),
  };
  service.paymentsService = {
    getHostRevenueByMonth: jest.fn().mockResolvedValue(revenueOfJanuary(totalRevenue)),
  };
  service.repository = {
    getBookedNights: jest.fn((userId, start) =>
      Promise.resolve({ bookedNights: bookedByMonth[start.getMonth()] ?? 0 })
    ),
    getAvailableNights: jest.fn((userId, start) =>
      Promise.resolve({ availableNights: availableByMonth[start.getMonth()] ?? 0 })
    ),
    getAverageLengthOfStay: jest.fn((userId, start) =>
      Promise.resolve({ averageLengthOfStay: start.getMonth() === 0 ? 2.5 : 0 })
    ),
    createKpiSnapshot: jest.fn(),
  };

  return service;
};

const eventFor = (queryStringParameters) => ({
  headers: { Authorization: "token" },
  queryStringParameters,
});

describe("Service.getMonthlyTrend", () => {
  it("returns the twelve months of the requested year in order, with the same KPI fields as metric=all", async () => {
    const service = buildService({ bookedByMonth: { 0: 10 }, availableByMonth: { 0: 20 } });

    const result = await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year: "2026" }));

    expect(result.year).toBe(2026);
    expect(result.months.map((month) => month.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(result.months[0]).toEqual({
      month: 1,
      revenue: { totalRevenue: 1000 },
      bookedNights: { bookedNights: 10 },
      availableNights: { availableNights: 20 },
      averageLengthOfStay: { averageLengthOfStay: 2.5 },
      averageDailyRate: "100.00",
      occupancyRate: "50.00",
      revenuePerAvailableRoom: "50.00",
    });
    expect(result.months[1].averageDailyRate).toBe("0.00");
    expect(result.months[1].occupancyRate).toBe("0.00");
  });

  it("queries each calendar month from its first to its last day, including a leap-year February", async () => {
    const service = buildService();

    await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year: "2024" }));

    const calls = service.repository.getBookedNights.mock.calls;
    expect(calls).toHaveLength(12);
    const [, februaryStart, februaryEnd] = calls.find(([, start]) => start.getMonth() === 1);
    expect([februaryStart.getFullYear(), februaryStart.getMonth(), februaryStart.getDate()]).toEqual([2024, 1, 1]);
    expect([februaryEnd.getFullYear(), februaryEnd.getMonth(), februaryEnd.getDate()]).toEqual([2024, 1, 29]);
    expect(februaryEnd.getHours()).toBe(23);
  });

  it("asks Stripe for the revenue of the requested year once and writes no KPI snapshots", async () => {
    const service = buildService();

    await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year: "2026" }));

    expect(service.paymentsService.getHostRevenueByMonth).toHaveBeenCalledTimes(1);
    expect(service.paymentsService.getHostRevenueByMonth.mock.calls[0][1]).toBe(2026);
    expect(service.authManager.authenticateUser).toHaveBeenCalledTimes(1);
    expect(service.repository.createKpiSnapshot).not.toHaveBeenCalled();
  });

  it("divides each month's own revenue by that month's booked nights", async () => {
    const service = buildService({ bookedByMonth: { 0: 10, 1: 10 }, availableByMonth: { 0: 20, 1: 20 } });
    service.paymentsService.getHostRevenueByMonth.mockResolvedValue(
      Array.from({ length: 12 }, (_, monthIndex) => ({ totalRevenue: monthIndex === 0 ? 1000 : 500 }))
    );

    const result = await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year: "2026" }));

    expect(result.months[0].averageDailyRate).toBe("100.00");
    expect(result.months[1].averageDailyRate).toBe("50.00");
    expect(result.months[1].revenuePerAvailableRoom).toBe("25.00");
  });

  it("still returns the months, with a zero rate and the error, when Stripe fails", async () => {
    const service = buildService({ bookedByMonth: { 0: 10 }, availableByMonth: { 0: 20 } });
    service.paymentsService.getHostRevenueByMonth.mockRejectedValue(new Error("Stripe down"));

    const result = await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year: "2026" }));

    expect(result.months).toHaveLength(12);
    expect(result.months[0].averageDailyRate).toBe("0.00");
    expect(result.months[0].revenue).toEqual({ totalRevenue: null, error: "Stripe down" });
    expect(result.months[0].bookedNights).toEqual({ bookedNights: 10 });
  });

  it("reports Stripe as not configured when the host has no Stripe account", async () => {
    const service = buildService();
    service.paymentsService.getHostRevenueByMonth.mockResolvedValue(null);

    const result = await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year: "2026" }));

    expect(result.months[0].revenue).toEqual({ totalRevenue: null, error: "Stripe not configured" });
  });

  it("uses the current year when no year is given", async () => {
    const service = buildService();

    const result = await service.getMonthlyTrend(eventFor({ metric: "monthlyTrend" }));

    expect(result.year).toBe(new Date().getFullYear());
  });

  it.each(["abc", "1999", "2101", "2026.5", ""])("rejects the year %p with a 400", async (year) => {
    const service = buildService();

    await expect(service.getMonthlyTrend(eventFor({ metric: "monthlyTrend", year }))).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(service.repository.getBookedNights).not.toHaveBeenCalled();
  });
});
