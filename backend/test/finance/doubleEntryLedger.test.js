import { describe, expect, it, test } from "@jest/globals";
import {
  calculateLedgerAccountBalances,
  createJournalEntry,
  createJournalLine,
  JOURNAL_LINE_DIRECTIONS,
} from "../../ORM/finance/doubleEntryLedger.js";

const SCOPE = Object.freeze({
  organizationId: "org-1",
  legalEntityId: "entity-1",
  accountingBookId: "trust-book-1",
});

const SOURCE_REFERENCE = Object.freeze({
  sourceSystem: "DOMITS",
  sourceType: "MANUAL_JOURNAL",
  sourceId: "source-1",
});

const makeLine = ({
  id,
  accountId,
  direction,
  amountMinorUnits = "1000",
  currency = "EUR",
  dimensions = {},
  description = null,
} = {}) => ({
  id,
  accountId,
  direction,
  money: { amountMinorUnits, currency },
  dimensions,
  description,
});

const makeEntry = ({
  id = "entry-1",
  scope = SCOPE,
  sourceReference = SOURCE_REFERENCE,
  accountingDate = "2026-12-07",
  description = "Test journal entry",
  lines = [
    makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT" }),
    makeLine({ id: "line-2", accountId: "owner-liability", direction: "CREDIT" }),
  ],
} = {}) =>
  createJournalEntry({
    id,
    scope,
    sourceReference,
    accountingDate,
    description,
    lines,
  });

describe("journal lines", () => {
  it("creates an immutable line with exact money and financial dimensions", () => {
    const line = createJournalLine(
      makeLine({
        id: "line-1",
        accountId: "cash",
        direction: JOURNAL_LINE_DIRECTIONS.DEBIT,
        amountMinorUnits: "9007199254740993",
        dimensions: { ownerId: "owner-1", propertyId: "property-1" },
      })
    );

    expect(line.money).toEqual({
      amountMinorUnits: "9007199254740993",
      currency: "EUR",
      fractionDigits: 2,
    });
    expect(line.dimensions.ownerId).toBe("owner-1");
    expect(Object.isFrozen(line)).toBe(true);
    expect(Object.isFrozen(line.money)).toBe(true);
    expect(Object.isFrozen(line.dimensions)).toBe(true);
  });

  it("rejects invalid directions", () => {
    expect(() =>
      createJournalLine(makeLine({ id: "line-1", accountId: "cash", direction: "debit" }))
    ).toThrow("DEBIT or CREDIT");
  });

  test.each(["0", "-1"])("rejects non-positive line amount %s", (amountMinorUnits) => {
    expect(() =>
      createJournalLine(
        makeLine({
          id: "line-1",
          accountId: "cash",
          direction: "DEBIT",
          amountMinorUnits,
        })
      )
    ).toThrow("greater than zero");
  });

  it("rejects unknown line fields and unsupported dimensions", () => {
    expect(() =>
      createJournalLine({
        ...makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT" }),
        postedAt: "2026-12-07T10:00:00Z",
      })
    ).toThrow("Unsupported journal line field");

    expect(() =>
      createJournalLine(
        makeLine({
          id: "line-1",
          accountId: "cash",
          direction: "DEBIT",
          dimensions: { unknownId: "value" },
        })
      )
    ).toThrow("Unsupported financial dimension");
  });
});

describe("journal entries", () => {
  it("accepts multiple debit and credit lines when their exact totals balance", () => {
    const entry = makeEntry({
      lines: [
        makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT", amountMinorUnits: "600" }),
        makeLine({ id: "line-2", accountId: "receivable", direction: "DEBIT", amountMinorUnits: "400" }),
        makeLine({ id: "line-3", accountId: "owner-liability", direction: "CREDIT", amountMinorUnits: "750" }),
        makeLine({ id: "line-4", accountId: "tax-liability", direction: "CREDIT", amountMinorUnits: "250" }),
      ],
    });

    expect(entry.totals).toEqual({
      currency: "EUR",
      debitMinorUnits: "1000",
      creditMinorUnits: "1000",
      lineCount: 4,
    });
    expect(Object.isFrozen(entry)).toBe(true);
    expect(Object.isFrozen(entry.lines)).toBe(true);
  });

  it("rejects fewer than two lines", () => {
    expect(() =>
      makeEntry({
        lines: [makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT" })],
      })
    ).toThrow("at least two lines");
  });

  it("rejects an entry with only one direction", () => {
    expect(() =>
      makeEntry({
        lines: [
          makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT" }),
          makeLine({ id: "line-2", accountId: "receivable", direction: "DEBIT" }),
        ],
      })
    ).toThrow("at least one debit and one credit");
  });

  it("rejects an unbalanced entry", () => {
    expect(() =>
      makeEntry({
        lines: [
          makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT", amountMinorUnits: "1000" }),
          makeLine({ id: "line-2", accountId: "owner-liability", direction: "CREDIT", amountMinorUnits: "999" }),
        ],
      })
    ).toThrow("unbalanced");
  });

  it("rejects entries that mix currencies", () => {
    expect(() =>
      makeEntry({
        lines: [
          makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT", amountMinorUnits: "1000", currency: "EUR" }),
          makeLine({ id: "line-2", accountId: "owner-liability", direction: "CREDIT", amountMinorUnits: "1000", currency: "USD" }),
        ],
      })
    ).toThrow("same currency");
  });

  it("rejects duplicate line IDs and missing accounting dates", () => {
    const duplicateLine = makeLine({ id: "same-line", accountId: "cash", direction: "DEBIT" });
    expect(() =>
      makeEntry({
        lines: [
          duplicateLine,
          makeLine({ id: "same-line", accountId: "owner-liability", direction: "CREDIT" }),
        ],
      })
    ).toThrow("unique within an entry");

    expect(() => makeEntry({ accountingDate: null })).toThrow("accountingDate is required");
  });

  it("rejects missing source references and malformed scopes", () => {
    expect(() => makeEntry({ sourceReference: null })).toThrow();
    expect(() => makeEntry({ scope: { organizationId: "org-1" } })).toThrow();
  });
});

describe("ledger account balances", () => {
  it("aggregates debit and credit totals by account and currency", () => {
    const firstEntry = makeEntry({
      id: "entry-1",
      lines: [
        makeLine({ id: "line-1", accountId: "cash", direction: "DEBIT", amountMinorUnits: "1000" }),
        makeLine({ id: "line-2", accountId: "owner-liability", direction: "CREDIT", amountMinorUnits: "1000" }),
      ],
    });
    const secondEntry = makeEntry({
      id: "entry-2",
      lines: [
        makeLine({ id: "line-3", accountId: "service-expense", direction: "DEBIT", amountMinorUnits: "250" }),
        makeLine({ id: "line-4", accountId: "cash", direction: "CREDIT", amountMinorUnits: "250" }),
      ],
    });

    expect(calculateLedgerAccountBalances({ journalEntries: [firstEntry, secondEntry], scope: SCOPE })).toEqual([
      {
        accountId: "cash",
        currency: "EUR",
        debitMinorUnits: "1000",
        creditMinorUnits: "250",
        netDebitMinorUnits: "750",
      },
      {
        accountId: "owner-liability",
        currency: "EUR",
        debitMinorUnits: "0",
        creditMinorUnits: "1000",
        netDebitMinorUnits: "-1000",
      },
      {
        accountId: "service-expense",
        currency: "EUR",
        debitMinorUnits: "250",
        creditMinorUnits: "0",
        netDebitMinorUnits: "250",
      },
    ]);
  });

  it("keeps currencies separate without applying foreign exchange", () => {
    const eurEntry = makeEntry({ id: "entry-eur" });
    const usdEntry = makeEntry({
      id: "entry-usd",
      lines: [
        makeLine({ id: "line-usd-1", accountId: "cash", direction: "DEBIT", currency: "USD" }),
        makeLine({ id: "line-usd-2", accountId: "owner-liability", direction: "CREDIT", currency: "USD" }),
      ],
    });

    const balances = calculateLedgerAccountBalances({
      journalEntries: [eurEntry, usdEntry],
      scope: SCOPE,
    });

    expect(balances.filter((balance) => balance.accountId === "cash")).toEqual([
      {
        accountId: "cash",
        currency: "EUR",
        debitMinorUnits: "1000",
        creditMinorUnits: "0",
        netDebitMinorUnits: "1000",
      },
      {
        accountId: "cash",
        currency: "USD",
        debitMinorUnits: "1000",
        creditMinorUnits: "0",
        netDebitMinorUnits: "1000",
      },
    ]);
  });

  it("rejects cross-scope entries and duplicate entry IDs", () => {
    const otherScopeEntry = makeEntry({
      id: "entry-other",
      scope: { ...SCOPE, accountingBookId: "operating-book-1" },
    });

    expect(() =>
      calculateLedgerAccountBalances({
        journalEntries: [otherScopeEntry],
        scope: SCOPE,
      })
    ).toThrow("Financial scope mismatch");

    expect(() =>
      calculateLedgerAccountBalances({
        journalEntries: [makeEntry({ id: "duplicate" }), makeEntry({ id: "duplicate" })],
        scope: SCOPE,
      })
    ).toThrow("unique within a balance projection");
  });

  it("returns an immutable empty projection for a valid scope", () => {
    const balances = calculateLedgerAccountBalances({ journalEntries: [], scope: SCOPE });

    expect(balances).toEqual([]);
    expect(Object.isFrozen(balances)).toBe(true);
  });
});