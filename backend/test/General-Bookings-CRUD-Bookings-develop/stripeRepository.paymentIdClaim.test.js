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

const setup = (affected = 1) => {
  const updateBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected }),
  };
  Database.getInstance.mockResolvedValue({
    createQueryBuilder: jest.fn().mockReturnValue(updateBuilder),
  });

  return { repository: new StripeRepository(), updateBuilder };
};

describe("StripeRepository payment ID claims", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("replaces only the exact payment ID observed by the retry", async () => {
    const { repository, updateBuilder } = setup();

    await expect(repository.updatePaymentId("booking-1", "pi_new", 12500, {
      expectedPaymentId: "pi_old",
    })).resolves.toBe(true);

    expect(updateBuilder.update).toHaveBeenCalledWith(Booking);
    expect(updateBuilder.set).toHaveBeenCalledWith({
      paymentid: "pi_new",
      total_price: 125,
      total_price_minor: "12500",
    });
    expect(updateBuilder.where).toHaveBeenCalledWith("id = :id", { id: "booking-1" });
    expect(updateBuilder.andWhere).toHaveBeenCalledWith(
      "status = :awaitingPaymentStatus AND (paymentid = :expectedPaymentId OR paymentid = :stripePaymentId)",
      {
        id: "booking-1",
        stripePaymentId: "pi_new",
        awaitingPaymentStatus: "Awaiting Payment",
        expectedPaymentId: "pi_old",
      }
    );
  });

  test("claims an unassigned or failed booking without replacing another valid payment", async () => {
    const { repository, updateBuilder } = setup(0);

    await expect(repository.updatePaymentId("booking-1", "pi_new", 12500)).resolves.toBe(false);

    expect(updateBuilder.andWhere).toHaveBeenCalledWith(
      "status = :awaitingPaymentStatus AND (paymentid IS NULL OR paymentid = :failedPaymentId OR paymentid = :stripePaymentId)",
      {
        id: "booking-1",
        stripePaymentId: "pi_new",
        awaitingPaymentStatus: "Awaiting Payment",
        failedPaymentId: "FAILED: ",
      }
    );
  });

  test("does not claim a booking that expired after the retry checked its status", async () => {
    const { repository, updateBuilder } = setup(0);

    await expect(repository.updatePaymentId("booking-1", "pi_new", 12500, {
      expectedPaymentId: "pi_old",
    })).resolves.toBe(false);

    expect(updateBuilder.andWhere).toHaveBeenCalledWith(
      expect.stringMatching(/^status = :awaitingPaymentStatus AND /),
      expect.objectContaining({ awaitingPaymentStatus: "Awaiting Payment" })
    );
  });
});
