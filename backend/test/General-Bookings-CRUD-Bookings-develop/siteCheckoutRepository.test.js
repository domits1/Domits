jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const SiteCheckoutRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/siteCheckoutRepository.js").default;

const readQuery = (row) => {
  const builder = {};
  ["select", "where", "andWhere", "orderBy", "addOrderBy"].forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  builder.getOne = jest.fn(async () => row);
  Database.getInstance.mockResolvedValue({
    getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => builder) })),
  });
  return builder;
};

describe("SiteCheckoutRepository", () => {
  test("reads the host's connected Stripe account by the host id", async () => {
    const query = readQuery({ account_id: "acct_1" });

    await expect(new SiteCheckoutRepository().findConnectedAccountId("host-1")).resolves.toBe("acct_1");
    expect(query.where).toHaveBeenCalledWith("account.user_id = :hostId", { hostId: "host-1" });
  });

  test("answers null when the host has no connected account", async () => {
    readQuery(null);

    await expect(new SiteCheckoutRepository().findConnectedAccountId("host-1")).resolves.toBeNull();
  });

  test("reads the site's active address, primary first", async () => {
    const query = readQuery({ domain: "al-monumento.example.test" });

    await expect(new SiteCheckoutRepository().findSiteUrl("site-1")).resolves.toBe("https://al-monumento.example.test");
    expect(query.where).toHaveBeenCalledWith("domain.site_id = :siteId", { siteId: "site-1" });
    expect(query.andWhere).toHaveBeenCalledWith("domain.status = :status", { status: "ACTIVE" });
    expect(query.orderBy).toHaveBeenCalledWith("domain.is_primary", "DESC");
    expect(query.addOrderBy).toHaveBeenCalledWith("domain.created_at", "ASC");
  });

  test("answers null when the site has no active address", async () => {
    readQuery(null);

    await expect(new SiteCheckoutRepository().findSiteUrl("site-1")).resolves.toBeNull();
  });

  test("asks Stripe for the account and creates the session with the idempotency key", async () => {
    const stripe = {
      accounts: { retrieve: jest.fn(async (id) => ({ id })) },
      checkout: { sessions: { create: jest.fn(async () => ({ id: "cs_1" })) } },
    };
    const repository = new SiteCheckoutRepository({ getStripe: async () => stripe });

    await expect(repository.retrieveAccount("acct_1")).resolves.toEqual({ id: "acct_1" });
    await repository.createSession({ mode: "payment" }, { idempotencyKey: "site-checkout-booking-1-1" });

    expect(stripe.checkout.sessions.create).toHaveBeenCalledWith(
      { mode: "payment" },
      { idempotencyKey: "site-checkout-booking-1-1" }
    );
  });
});
