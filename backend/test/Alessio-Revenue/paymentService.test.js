const mockTransfersList = jest.fn();
const mockGetStripeAccount = jest.fn();
const mockAuthenticateUser = jest.fn();

jest.mock("stripe", () =>
  jest.fn().mockImplementation(() => ({
    transfers: { list: (...args) => mockTransfersList(...args) },
  }))
);

jest.mock("../../functions/Alessio-Revenue/data/repository.js", () => ({
  Repository: jest.fn().mockImplementation(() => ({
    getExistingStripeRevenueAccount: (...args) => mockGetStripeAccount(...args),
  })),
}));

jest.mock("../../functions/Alessio-Revenue/auth/authManager.js", () =>
  jest.fn().mockImplementation(() => ({
    authenticateUser: (...args) => mockAuthenticateUser(...args),
  }))
);

import { PaymentsService } from "../../functions/Alessio-Revenue/business/service/paymentService.js";

const EVENT = { headers: { Authorization: "token" } };

const unixAt = (year, monthIndex, day) => Math.floor(new Date(year, monthIndex, day, 12).getTime() / 1000);

const transfer = (created, customerPaid, platformFee) => ({
  created,
  source_transaction: { amount: customerPaid, application_fee: { amount: platformFee } },
});

const asStripeList = (...transfers) => ({
  async *[Symbol.asyncIterator]() {
    yield* transfers;
  },
});

describe("PaymentsService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAuthenticateUser.mockResolvedValue({ sub: "host-1" });
    mockGetStripeAccount.mockResolvedValue({ account_id: "acct_1" });
    mockTransfersList.mockReturnValue(asStripeList());
  });

  describe("getTotalHostRevenue", () => {
    it("adds up what the host receives (customer paid minus the platform fee) over every transfer Stripe returns", async () => {
      mockTransfersList.mockReturnValue(
        asStripeList(transfer(unixAt(2026, 10, 3), 10000, 1500), transfer(unixAt(2026, 10, 9), 20000, 3000))
      );

      const result = await new PaymentsService().getTotalHostRevenue(EVENT);

      expect(result.totalRevenue).toBe(255);
    });

    it("asks Stripe only for transfers created inside the given range", async () => {
      const start = new Date(2026, 10, 1);
      const end = new Date(2026, 10, 30, 23, 59, 59, 999);

      await new PaymentsService().getTotalHostRevenue(EVENT, start, end);

      expect(mockTransfersList).toHaveBeenCalledTimes(1);
      expect(mockTransfersList.mock.calls[0][0]).toMatchObject({
        destination: "acct_1",
        created: { gte: Math.floor(start.getTime() / 1000), lte: Math.floor(end.getTime() / 1000) },
      });
    });

    it("sends no created filter when no range is given", async () => {
      await new PaymentsService().getTotalHostRevenue(EVENT);

      expect(mockTransfersList.mock.calls[0][0]).not.toHaveProperty("created");
    });

    it("reports Stripe as not configured, without calling Stripe, when the host has no account", async () => {
      mockGetStripeAccount.mockResolvedValue(null);

      const result = await new PaymentsService().getTotalHostRevenue(EVENT);

      expect(result).toEqual({ totalRevenue: null, formattedTotalRevenue: null, error: "Stripe not configured" });
      expect(mockTransfersList).not.toHaveBeenCalled();
    });
  });

  describe("getHostRevenueByMonth", () => {
    it("asks Stripe once for the whole year and puts each transfer in the month it was created", async () => {
      mockTransfersList.mockReturnValue(
        asStripeList(
          transfer(unixAt(2026, 1, 10), 10000, 1500),
          transfer(unixAt(2026, 1, 20), 20000, 3000),
          transfer(unixAt(2026, 10, 5), 40000, 6000)
        )
      );

      const months = await new PaymentsService().getHostRevenueByMonth(EVENT, 2026);

      expect(mockTransfersList).toHaveBeenCalledTimes(1);
      expect(mockTransfersList.mock.calls[0][0].created).toEqual({
        gte: Math.floor(new Date(2026, 0, 1).getTime() / 1000),
        lte: Math.floor(new Date(2026, 11, 31, 23, 59, 59, 999).getTime() / 1000),
      });
      expect(months).toHaveLength(12);
      expect(months.map((month) => month.totalRevenue)).toEqual([0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 340, 0]);
    });

    it("returns null, without calling Stripe, when the host has no account", async () => {
      mockGetStripeAccount.mockResolvedValue(null);

      expect(await new PaymentsService().getHostRevenueByMonth(EVENT, 2026)).toBeNull();
      expect(mockTransfersList).not.toHaveBeenCalled();
    });
  });
});
