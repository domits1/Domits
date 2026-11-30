import { describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { Stripe_Connected_Accounts } from "database/models/Stripe_Connected_Accounts";
import StripeAccountRepository from "../../functions/general-crud-payment-handler/data/stripeAccountRepository.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const buildDatabase = ({ affected = 1, currentAccount = null } = {}) => {
  const updateBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ affected }),
  };
  const lookupBuilder = {
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(currentAccount),
  };
  const createQueryBuilder = jest.fn(() => updateBuilder);
  const selectQueryBuilder = jest.fn(() => lookupBuilder);
  const getRepository = jest.fn(() => ({ createQueryBuilder: selectQueryBuilder }));

  Database.getInstance.mockResolvedValue({
    createQueryBuilder,
    getRepository,
  });

  return { updateBuilder, lookupBuilder, createQueryBuilder, getRepository };
};

describe("StripeAccountRepository.replaceStripeAccount", () => {
  it("only replaces the mapping when the saved account ID is still the expected previous ID", async () => {
    const { updateBuilder } = buildDatabase();
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000
    );

    expect(result).toBe(true);
    expect(updateBuilder.where).toHaveBeenCalledWith(
      "user_id = :user_id AND account_id = :previous_account_id",
      { user_id: "host-1", previous_account_id: "acct_old" }
    );
    expect(updateBuilder.set).toHaveBeenCalledWith({
      account_id: "acct_new",
      updated_at: 1790000000,
    });
  });

  it("treats a concurrent replacement with the same idempotent account as success", async () => {
    const { updateBuilder, lookupBuilder, getRepository } = buildDatabase({
      affected: 0,
      currentAccount: { account_id: "acct_new" },
    });
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000
    );

    expect(result).toBe(true);
    expect(updateBuilder.execute).toHaveBeenCalledTimes(1);
    expect(getRepository).toHaveBeenCalledWith(Stripe_Connected_Accounts);
    expect(lookupBuilder.getOne).toHaveBeenCalledTimes(1);
  });

  it("rejects a stale replacement when the mapping now points to another account", async () => {
    buildDatabase({
      affected: 0,
      currentAccount: { account_id: "acct_other" },
    });
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000
    );

    expect(result).toBe(false);
  });
});
