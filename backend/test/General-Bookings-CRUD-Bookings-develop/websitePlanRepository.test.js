jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const WebsitePlanRepository =
  require("../../functions/General-Bookings-CRUD-Bookings-develop/data/websitePlanRepository.js").default;

const planQuery = (row) => {
  const builder = {};
  ["where", "andWhere", "orderBy"].forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  builder.getOne = jest.fn(async () => row);
  Database.getInstance.mockResolvedValue({
    getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => builder) })),
  });
  return builder;
};

describe("WebsitePlanRepository", () => {
  test("reads the host's current plan with the website plan's own scope", async () => {
    const query = planQuery({ plan: "elite" });

    await expect(new WebsitePlanRepository().findCurrentPlanName("host-1")).resolves.toBe("elite");
    expect(query.where).toHaveBeenCalledWith("plan.account_id = :accountId", { accountId: "host-1" });
    expect(query.andWhere).toHaveBeenCalledWith("plan.status IN (:...statuses)", {
      statuses: ["ACTIVE", "PAST_DUE", "TRIALING"],
    });
    expect(query.andWhere).toHaveBeenCalledWith("plan.effective_from <= CURRENT_TIMESTAMP");
    expect(query.andWhere).toHaveBeenCalledWith(
      "(plan.effective_until IS NULL OR plan.effective_until > CURRENT_TIMESTAMP)"
    );
    expect(query.orderBy).toHaveBeenCalledWith("plan.effective_from", "DESC");
  });

  test("answers null when the host has no current plan", async () => {
    planQuery(null);

    await expect(new WebsitePlanRepository().findCurrentPlanName("host-1")).resolves.toBeNull();
  });

  test("lets a failed lookup fail instead of falling back to Essentials", async () => {
    planQuery(null).getOne.mockRejectedValue(new Error("database down"));

    await expect(new WebsitePlanRepository().findCurrentPlanName("host-1")).rejects.toThrow("database down");
  });
});
