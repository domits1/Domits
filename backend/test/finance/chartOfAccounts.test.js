import { describe, expect, it, test } from "@jest/globals";
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_NORMAL_BALANCES,
  assertLedgerAccountsExist,
  createChartOfAccounts,
  createLedgerAccount,
} from "../../ORM/finance/chartOfAccounts.js";

const SCOPE = Object.freeze({
  organizationId: "org-1",
  legalEntityId: "entity-1",
  accountingBookId: "trust-book-1",
});

const makeAccount = ({
  id = "account-1",
  code = "1000",
  name = "Cash",
  category = ACCOUNT_CATEGORIES.ASSET,
  ...overrides
} = {}) => ({
  id,
  scope: SCOPE,
  code,
  name,
  category,
  ...overrides,
});

const makeChart = (accounts = [makeAccount()]) =>
  createChartOfAccounts({
    scope: SCOPE,
    accounts,
  });

describe("ledger account definitions", () => {
  it("creates an immutable scoped account with a derived normal balance", () => {
    const account = createLedgerAccount(
      makeAccount({
        id: "cash",
        code: "1000",
        name: "Cash on hand",
      })
    );

    expect(account).toMatchObject({
      id: "cash",
      code: "1000",
      name: "Cash on hand",
      category: ACCOUNT_CATEGORIES.ASSET,
      normalBalance: ACCOUNT_NORMAL_BALANCES.DEBIT,
      isContraAccount: false,
      parentAccountId: null,
      description: null,
    });
    expect(account.scope).toEqual(SCOPE);
    expect(Object.isFrozen(account)).toBe(true);
    expect(Object.isFrozen(account.scope)).toBe(true);
  });

  test.each([
    [ACCOUNT_CATEGORIES.ASSET, ACCOUNT_NORMAL_BALANCES.DEBIT],
    [ACCOUNT_CATEGORIES.LIABILITY, ACCOUNT_NORMAL_BALANCES.CREDIT],
    [ACCOUNT_CATEGORIES.EQUITY, ACCOUNT_NORMAL_BALANCES.CREDIT],
    [ACCOUNT_CATEGORIES.REVENUE, ACCOUNT_NORMAL_BALANCES.CREDIT],
    [ACCOUNT_CATEGORIES.EXPENSE, ACCOUNT_NORMAL_BALANCES.DEBIT],
  ])("assigns the normal balance for %s accounts", (category, normalBalance) => {
    const account = createLedgerAccount(
      makeAccount({
        id: "account-" + category.toLowerCase(),
        code: category,
        category,
      })
    );

    expect(account.normalBalance).toBe(normalBalance);
    expect(Object.isFrozen(account)).toBe(true);
    expect(Object.isFrozen(account.scope)).toBe(true);
  });

  it("reverses the normal balance for contra accounts", () => {
    expect(
      createLedgerAccount(makeAccount({ isContraAccount: true })).normalBalance
    ).toBe(ACCOUNT_NORMAL_BALANCES.CREDIT);
    expect(
      createLedgerAccount(
        makeAccount({ category: ACCOUNT_CATEGORIES.REVENUE, isContraAccount: true })
      ).normalBalance
    ).toBe(ACCOUNT_NORMAL_BALANCES.DEBIT);
  });

  it("normalizes the code and name while preserving leading zeroes", () => {
    const account = createLedgerAccount(
      makeAccount({ code: "ab-0010", name: "  Cash on hand  " })
    );

    expect(account.code).toBe("AB-0010");
    expect(account.name).toBe("Cash on hand");
    expect(account.description).toBeNull();
    expect(account.parentAccountId).toBeNull();
  });

  test.each([
    [{ id: " ", code: "1000", name: "Cash", category: ACCOUNT_CATEGORIES.ASSET }, "account.id"],
    [{ id: "a1", code: "", name: "Cash", category: ACCOUNT_CATEGORIES.ASSET }, "account.code"],
    [{ id: "a1", code: "1000", name: " ", category: ACCOUNT_CATEGORIES.ASSET }, "account.name"],
    [{ id: "a1", code: "1000", name: "Cash", category: "BANK" }, "account.category"],
  ])("rejects invalid account definitions", (input, message) => {
    expect(() => createLedgerAccount({ ...input, scope: SCOPE })).toThrow(message);
  });

  it("rejects invalid contra flags, descriptions and unknown fields", () => {
    expect(() => createLedgerAccount(makeAccount({ isContraAccount: "yes" }))).toThrow(
      "isContraAccount must be a boolean"
    );
    expect(() => createLedgerAccount(makeAccount({ normalBalance: "CREDIT" }))).toThrow(
      "normalBalance must match"
    );
    expect(() => createLedgerAccount(makeAccount({ description: " " }))).toThrow(
      "description must be a non-empty string"
    );
    expect(() =>
      createLedgerAccount(makeAccount({ bankAccountId: "bank-1" }))
    ).toThrow("Unsupported account field");
  });
});

describe("chart of accounts", () => {
  it("creates a deterministic, immutable chart scoped to one accounting book", () => {
    const chart = makeChart([
      makeAccount({ id: "revenue", code: "4000", category: ACCOUNT_CATEGORIES.REVENUE, name: "Rental income" }),
      makeAccount({ id: "cash", code: "1000", name: "Cash" }),
    ]);

    expect(chart.scope).toEqual(SCOPE);
    expect(chart.accounts.map(({ id }) => id)).toEqual(["cash", "revenue"]);
    expect(Object.isFrozen(chart)).toBe(true);
    expect(Object.isFrozen(chart.accounts)).toBe(true);
  });

  it("rejects accounts from a different financial scope", () => {
    expect(() =>
      makeChart([
        makeAccount({
          scope: { ...SCOPE, accountingBookId: "operating-book-1" },
        }),
      ])
    ).toThrow("Financial scope mismatch");
  });

  it("rejects duplicate account IDs and case-insensitive duplicate codes", () => {
    expect(() =>
      makeChart([
        makeAccount({ id: "cash-a", code: "1000" }),
        makeAccount({ id: "cash-a", code: "1001" }),
      ])
    ).toThrow("IDs must be unique");

    expect(() =>
      makeChart([
        makeAccount({ id: "cash-a", code: "cash" }),
        makeAccount({ id: "cash-b", code: "CASH" }),
      ])
    ).toThrow("codes must be unique");
  });

  it("requires every parent to exist and rejects self-parenting", () => {
    expect(() =>
      makeChart([makeAccount({ parentAccountId: "missing-parent" })])
    ).toThrow("parent account must exist");

    expect(() =>
      makeChart([makeAccount({ parentAccountId: "account-1" })])
    ).toThrow("cannot be its own parent");
  });

  it("rejects parent cycles", () => {
    expect(() =>
      makeChart([
        makeAccount({ id: "a", code: "1000", parentAccountId: "b" }),
        makeAccount({ id: "b", code: "1001", parentAccountId: "a" }),
      ])
    ).toThrow("parent-account cycles");
  });

  it("validates deep account hierarchies without recursive traversal", () => {
    const accounts = Array.from({ length: 2500 }, (_, index) =>
      makeAccount({
        id: "account-" + index,
        code: String(index + 1).padStart(4, "0"),
        parentAccountId: index === 0 ? null : "account-" + (index - 1),
      })
    );

    expect(makeChart(accounts).accounts).toHaveLength(2500);
  });

  it("allows an empty chart as a valid book-scoped catalogue", () => {
    expect(makeChart([]).accounts).toEqual([]);
  });
});

describe("ledger account reference validation", () => {
  it("checks all journal account references against the chart and book", () => {
    const chart = makeChart([
      makeAccount({ id: "cash", code: "1000" }),
      makeAccount({ id: "owner-liability", code: "2000", category: ACCOUNT_CATEGORIES.LIABILITY }),
    ]);

    expect(
      assertLedgerAccountsExist({
        chart,
        accountIds: ["cash", "owner-liability", "cash"],
        scope: SCOPE,
      })
    ).toBe(true);
  });

  it("rejects unknown account references and cross-book charts", () => {
    const chart = makeChart();

    expect(() =>
      assertLedgerAccountsExist({
        chart,
        accountIds: ["missing-account"],
        scope: SCOPE,
      })
    ).toThrow("does not exist in the supplied accounting book");

    expect(() =>
      assertLedgerAccountsExist({
        chart,
        accountIds: ["account-1"],
        scope: { ...SCOPE, accountingBookId: "operating-book-1" },
      })
    ).toThrow("Financial scope mismatch");
  });
});
