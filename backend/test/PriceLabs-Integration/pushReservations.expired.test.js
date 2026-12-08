import { jest } from "@jest/globals";

jest.mock("../../functions/PriceLabs-Integration/business/service/priceLabsApiClient.js", () => ({
  pushReservations: jest.fn(),
}));
jest.mock("../../functions/PriceLabs-Integration/data/repository.js", () => ({ Repository: jest.fn() }));
jest.mock("../../functions/PriceLabs-Integration/data/systemManagerRepository.js", () => ({
  SystemManagerRepository: jest.fn(),
}));

import * as api from "../../functions/PriceLabs-Integration/business/service/priceLabsApiClient.js";
import { Repository } from "../../functions/PriceLabs-Integration/data/repository.js";
import { SystemManagerRepository } from "../../functions/PriceLabs-Integration/data/systemManagerRepository.js";
import { PriceLabsService } from "../../functions/PriceLabs-Integration/business/service/priceLabsService.js";

const expiredBooking = {
  id: "b-expired",
  property_id: "prop-1",
  status: "Expired",
  arrivaldate: Date.parse("2026-12-10T00:00:00Z"),
  departuredate: Date.parse("2026-12-12T00:00:00Z"),
  createdat: Date.parse("2026-11-01T00:00:00Z"),
  total_price: 250,
  currency: "EUR",
};

const createService = (bookings) => {
  Repository.mockImplementation(() => ({
    getConnectionByHost: jest.fn().mockResolvedValue({ is_active: true, last_listings_sync_at: 1 }),
    getBookingsByHost: jest.fn().mockResolvedValue(bookings),
    getPropertiesByHost: jest.fn().mockResolvedValue([{ id: "prop-1", cleaning_fee: null }]),
    updateSyncStatus: jest.fn().mockResolvedValue(undefined),
  }));
  SystemManagerRepository.mockImplementation(() => ({ getParameter: jest.fn().mockResolvedValue("value") }));
  api.pushReservations.mockResolvedValue({ success: [] });
  return new PriceLabsService();
};

describe("PriceLabsService.pushReservations for an expired booking", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, "log").mockImplementation(() => {});
  });
  afterEach(() => jest.restoreAllMocks());

  test("sends an expired booking as canceled, so PriceLabs frees its nights", async () => {
    const service = createService([expiredBooking]);

    await service.pushReservations("host-1");

    const entries = api.pushReservations.mock.calls[0][2].flatMap((listing) => listing.data);
    expect(entries.find((entry) => entry.reservation_id === "b-expired")).toEqual(
      expect.objectContaining({ status: "canceled" })
    );
  });
});
