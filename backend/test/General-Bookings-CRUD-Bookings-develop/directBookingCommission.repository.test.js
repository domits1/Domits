const originalTestEnv = process.env.TEST;
const originalStripeMode = process.env.STRIPE_MODE;
process.env.TEST = "true";
process.env.STRIPE_MODE = "test";

jest.mock("stripe", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({})),
}));
jest.mock("../../functions/General-Bookings-CRUD-Bookings-develop/data/systemManagerRepository.js", () => ({
  __esModule: true,
  default: class {
    getSystemManagerParameter = jest.fn().mockResolvedValue("sk_test_mock");
  },
}));
jest.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: jest.fn(),
}));
jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const StripeRepository = require("../../functions/General-Bookings-CRUD-Bookings-develop/data/stripeRepository.js").default;

const createQueryBuilder = (annualRevenueCents) => {
  const builder = {};
  ["select", "where", "andWhere"].forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  builder.getRawOne = jest.fn().mockResolvedValue({ annual_revenue_cents: String(annualRevenueCents) });
  return builder;
};

describe("StripeRepository Direct Booking commission", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (originalTestEnv === undefined) delete process.env.TEST;
    else process.env.TEST = originalTestEnv;
    if (originalStripeMode === undefined) delete process.env.STRIPE_MODE;
    else process.env.STRIPE_MODE = originalStripeMode;
  });

  test("calculates the tier using paid_at in the UTC payment year, not createdat", async () => {
    const booking = {
      id: "booking-current",
      hostid: "host-1",
      booking_source: "STANDALONE_SITE",
      commissionable_accommodation_cents: "100000",
      commission_rate: 0.049,
      commission_amount_cents: "4900",
      commission_annual_revenue_cents: "25100000",
      commission_year: 2026,
    };
    const query = createQueryBuilder(24_900_000);
    const bookingRepository = {
      findOneBy: jest.fn().mockResolvedValue(booking),
      createQueryBuilder: jest.fn().mockReturnValue(query),
    };
    const database = { getRepository: jest.fn().mockReturnValue(bookingRepository) };
    const repository = new StripeRepository({
      databaseProvider: async () => database,
      stripeProvider: async () => ({}),
      clock: () => new Date("2026-12-08T12:00:00.000Z"),
    });

    await expect(repository.getDirectBookingCommission("booking-current", "host-1")).resolves.toMatchObject({
      rateBasisPoints: 450,
      commissionAmountCents: 4500,
      annualRevenueCents: 25_000_000,
      year: 2026,
    });

    expect(query.where).toHaveBeenCalledWith("booking.hostid = :hostId", { hostId: "host-1" });
    expect(query.andWhere).toHaveBeenCalledWith("booking.paid_at >= :yearStart", {
      yearStart: Date.UTC(2026, 0, 1),
    });
    expect(query.andWhere).toHaveBeenCalledWith("booking.paid_at < :nextYearStart", {
      nextYearStart: Date.UTC(2027, 0, 1),
    });
    expect(query.andWhere).not.toHaveBeenCalledWith(expect.stringContaining("createdat"), expect.anything());
  });

  test("creates the PaymentIntent from the stored guest total and accommodation-only commission", async () => {
    const booking = {
      id: "booking-1",
      hostid: "host-1",
      booking_source: "STANDALONE_SITE",
      commissionable_accommodation_cents: "76000",
      total_price_minor: "81000",
      total_price: 810,
    };
    const query = createQueryBuilder(0);
    const bookingRepository = {
      findOneBy: jest.fn().mockResolvedValue(booking),
      createQueryBuilder: jest.fn().mockReturnValue(query),
    };
    const database = { getRepository: jest.fn().mockReturnValue(bookingRepository) };
    const stripe = { paymentIntents: { create: jest.fn().mockResolvedValue({ id: "pi_direct", client_secret: "secret_direct" }) } };
    const repository = new StripeRepository({
      databaseProvider: async () => database,
      stripeProvider: async () => stripe,
      clock: () => new Date("2026-12-08T12:00:00.000Z"),
    });

    const result = await repository.createPaymentIntent(
      "acct_host",
      "property-1",
      { arrivalDate: 1000, departureDate: 2000 },
      "booking-1",
      { hostId: "host-1", attemptId: "attempt-1" }
    );

    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 81000,
        currency: "eur",
        transfer_data: { destination: "acct_host" },
        application_fee_amount: 3724,
        metadata: expect.objectContaining({
          bookingSource: "STANDALONE_SITE",
          commissionRateBasisPoints: "490",
          commissionAmountCents: "3724",
          commissionableAccommodationCents: "76000",
          annualRevenueCents: "76000",
          commissionYear: "2026",
        }),
      }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining("attempt-1") })
    );
    expect(result.breakdown).toEqual({
      customerPays: 81000,
      hostReceives: 77276,
      platformFeeGross: 3724,
    });
    expect(result.commission).toMatchObject({ rateBasisPoints: 490, commissionAmountCents: 3724 });
  });

  test("persists the commission snapshot with the conditional payment claim", async () => {
    const updateBuilder = {};
    ["update", "set", "where", "andWhere"].forEach((method) => {
      updateBuilder[method] = jest.fn(() => updateBuilder);
    });
    updateBuilder.execute = jest.fn().mockResolvedValue({ affected: 1 });
    const database = { createQueryBuilder: jest.fn().mockReturnValue(updateBuilder) };
    const repository = new StripeRepository({
      databaseProvider: async () => database,
      stripeProvider: async () => ({}),
    });

    await expect(repository.updatePaymentId("booking-1", "pi_saved", 81000, {
      commission: {
        rate: 0.049,
        rateBasisPoints: 490,
        commissionAmountCents: 3724,
        annualRevenueCents: 76000,
        year: 2026,
      },
    })).resolves.toBe(true);

    expect(updateBuilder.set).toHaveBeenCalledWith(expect.objectContaining({
      paymentid: "pi_saved",
      total_price: 810,
      total_price_minor: "81000",
      commission_rate: 0.049,
      commission_amount_cents: "3724",
      commission_annual_revenue_cents: "76000",
      commission_year: 2026,
    }));
    expect(updateBuilder.andWhere).toHaveBeenCalledTimes(1);
    expect(updateBuilder.andWhere.mock.calls[0][0]).toContain("paymentid IS NULL");
  });
});
