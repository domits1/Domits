import { describe, expect, it, jest } from "@jest/globals";
import Database from "database";
import { Stripe_Connected_Accounts } from "database/models/Stripe_Connected_Accounts";
import { Company_Profile } from "database/models/Company_Profile";
import { StripeAccountRecoveryAudit } from "database/models/StripeAccountRecoveryAudit";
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
  const auditInsertBuilder = {
    insert: jest.fn().mockReturnThis(),
    into: jest.fn().mockReturnThis(),
    values: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ identifiers: [{ id: "audit-id" }] }),
  };
  const lookupBuilder = {
    where: jest.fn().mockReturnThis(),
    getOne: jest.fn().mockResolvedValue(currentAccount),
  };
  const createQueryBuilder = jest.fn()
    .mockReturnValueOnce(updateBuilder)
    .mockReturnValueOnce(auditInsertBuilder);
  const selectQueryBuilder = jest.fn(() => lookupBuilder);
  const getRepository = jest.fn(() => ({ createQueryBuilder: selectQueryBuilder }));
  const manager = { createQueryBuilder, getRepository };
  const transaction = jest.fn(async (work) => work(manager));

  Database.getInstance.mockResolvedValue({ transaction });

  return {
    updateBuilder,
    auditInsertBuilder,
    lookupBuilder,
    createQueryBuilder,
    getRepository,
    transaction,
  };
};

describe("StripeAccountRepository.getCompanyCountry", () => {
  it("returns the country saved in the authenticated host's company profile", async () => {
    const findOne = jest.fn().mockResolvedValue({ country: "Thailand" });
    const getRepository = jest.fn().mockReturnValue({ findOne });
    Database.getInstance.mockResolvedValue({ getRepository });
    const repository = new StripeAccountRepository();

    await expect(repository.getCompanyCountry("host-1")).resolves.toBe("Thailand");

    expect(getRepository).toHaveBeenCalledWith(Company_Profile);
    expect(findOne).toHaveBeenCalledWith({
      where: { host_id: "host-1" },
      select: { country: true },
    });
  });

  it("returns null when the host has no company country saved", async () => {
    const findOne = jest.fn().mockResolvedValue(null);
    const getRepository = jest.fn().mockReturnValue({ findOne });
    Database.getInstance.mockResolvedValue({ getRepository });
    const repository = new StripeAccountRepository();

    await expect(repository.getCompanyCountry("host-1")).resolves.toBeNull();
  });
});

describe("StripeAccountRepository.replaceStripeAccount", () => {
  it("conditionally replaces the mapping and writes its recovery audit in the same transaction", async () => {
    const database = buildDatabase();
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000,
      { stripeRequestId: "req_recovery", createdAt: 1790000000123 }
    );

    expect(result).toBe(true);
    expect(database.transaction).toHaveBeenCalledTimes(1);
    expect(database.updateBuilder.where).toHaveBeenCalledWith(
      "user_id = :user_id AND account_id = :previous_account_id",
      { user_id: "host-1", previous_account_id: "acct_old" }
    );
    expect(database.updateBuilder.set).toHaveBeenCalledWith({
      account_id: "acct_new",
      updated_at: 1790000000,
    });
    expect(database.auditInsertBuilder.into).toHaveBeenCalledWith(StripeAccountRecoveryAudit);
    expect(database.auditInsertBuilder.values).toHaveBeenCalledWith({
      user_id: "host-1",
      previous_account_id: "acct_old",
      new_account_id: "acct_new",
      stripe_request_id: "req_recovery",
      recovery_reason: "account_invalid",
      previous_country: null,
      new_country: null,
      created_at: 1790000000123,
    });
  });

  it("records the reason and country transition for a country-mismatch recovery", async () => {
    const database = buildDatabase();
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000,
      {
        stripeRequestId: null,
        reason: "country_mismatch",
        previousCountry: "NL",
        newCountry: "DE",
        createdAt: 1790000000123,
      }
    );

    expect(result).toBe(true);
    expect(database.auditInsertBuilder.values).toHaveBeenCalledWith({
      user_id: "host-1",
      previous_account_id: "acct_old",
      new_account_id: "acct_new",
      stripe_request_id: null,
      recovery_reason: "country_mismatch",
      previous_country: "NL",
      new_country: "DE",
      created_at: 1790000000123,
    });
  });

  it("does not duplicate the audit row when a concurrent retry already stored the same account", async () => {
    const database = buildDatabase({
      affected: 0,
      currentAccount: { account_id: "acct_new" },
    });
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000,
      { stripeRequestId: "req_recovery", createdAt: 1790000000123 }
    );

    expect(result).toBe(true);
    expect(database.getRepository).toHaveBeenCalledWith(Stripe_Connected_Accounts);
    expect(database.lookupBuilder.getOne).toHaveBeenCalledTimes(1);
    expect(database.auditInsertBuilder.execute).not.toHaveBeenCalled();
  });

  it("rejects a stale replacement when the mapping now points to another account", async () => {
    const database = buildDatabase({
      affected: 0,
      currentAccount: { account_id: "acct_other" },
    });
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000,
      { stripeRequestId: "req_recovery", createdAt: 1790000000123 }
    );

    expect(result).toBe(false);
    expect(database.auditInsertBuilder.execute).not.toHaveBeenCalled();
  });

  it("retries the mapping and audit transaction after a DSQL serialization conflict", async () => {
    const database = buildDatabase();
    database.transaction.mockRejectedValueOnce(Object.assign(new Error("serialization conflict"), { code: "40001" }));
    const repository = new StripeAccountRepository();

    const result = await repository.replaceStripeAccount(
      "host-1",
      "acct_old",
      "acct_new",
      1790000000,
      { stripeRequestId: "req_recovery", createdAt: 1790000000123 }
    );

    expect(result).toBe(true);
    expect(database.transaction).toHaveBeenCalledTimes(2);
    expect(database.auditInsertBuilder.execute).toHaveBeenCalledTimes(1);
  });

  it("propagates an audit insert failure to the enclosing transaction", async () => {
    const database = buildDatabase();
    database.auditInsertBuilder.execute.mockRejectedValue(new Error("audit table unavailable"));
    const repository = new StripeAccountRepository();

    await expect(
      repository.replaceStripeAccount(
        "host-1",
        "acct_old",
        "acct_new",
        1790000000,
        { stripeRequestId: "req_recovery", createdAt: 1790000000123 }
      )
    ).rejects.toThrow("audit table unavailable");
    expect(database.transaction).toHaveBeenCalledTimes(1);
  });
});
