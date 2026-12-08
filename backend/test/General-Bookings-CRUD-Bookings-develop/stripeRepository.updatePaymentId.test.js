jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

jest.mock("stripe", () => jest.fn().mockImplementation(() => ({})));

jest.mock("../../functions/General-Bookings-CRUD-Bookings-develop/data/systemManagerRepository.js", () => ({
  __esModule: true,
  default: class {
    getSystemManagerParameter = jest.fn().mockResolvedValue("sk_test_mock");
  },
}));

jest.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: jest.fn(),
}));

import Database from "database";
import { Booking } from "database/models/Booking";
import StripeRepository from "../../functions/General-Bookings-CRUD-Bookings-develop/data/stripeRepository.js";

const setup = () => {
  const updateBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  const client = {
    createQueryBuilder: jest.fn().mockReturnValue(updateBuilder),
  };
  Database.getInstance.mockResolvedValue(client);

  return { repository: new StripeRepository(), updateBuilder };
};

describe("StripeRepository.updatePaymentId", () => {
  let warnSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  test("stores the payment id even when the supplied total is invalid", async () => {
    const { repository, updateBuilder } = setup();

    await repository.updatePaymentId("booking-1", "pi_saved", Number.NaN);

    expect(updateBuilder.update).toHaveBeenCalledWith(Booking);
    expect(updateBuilder.set).toHaveBeenCalledWith({ paymentid: "pi_saved" });
    expect(updateBuilder.where).toHaveBeenCalledWith("id = :id", { id: "booking-1" });
    expect(updateBuilder.andWhere).toHaveBeenCalledWith(
      "(paymentid IS NULL OR paymentid = :failedPaymentId OR paymentid = :stripePaymentId)",
      { id: "booking-1", stripePaymentId: "pi_saved", failedPaymentId: "FAILED: " }
    );
    expect(warnSpy).toHaveBeenCalledWith(JSON.stringify({
      event: "BOOKING_TOTAL_CENTS_INVALID",
      bookingId: "booking-1",
    }));
  });

  test("rounds decimal minor-unit input before storing both compatible amounts", async () => {
    const { repository, updateBuilder } = setup();

    await repository.updatePaymentId("booking-1", "pi_saved", 123.6);

    expect(updateBuilder.set).toHaveBeenCalledWith({
      paymentid: "pi_saved",
      total_price: 1.24,
      total_price_minor: "124",
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
