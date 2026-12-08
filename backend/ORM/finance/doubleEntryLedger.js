import {
  assertFinancialScopeMatches,
  createFinancialDimensions,
  createFinancialRecordContext,
  createFinancialScope,
  createMoney,
} from "./domainModel.js";

export const JOURNAL_LINE_DIRECTIONS = Object.freeze({
  DEBIT: "DEBIT",
  CREDIT: "CREDIT",
});

const requireObject = (value, fieldName) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(fieldName + " must be an object.");
  }
  return value;
};

const rejectUnknownFields = (value, allowedFields, fieldName) => {
  const unknownField = Object.keys(value).find((field) => !allowedFields.includes(field));
  if (unknownField) {
    throw new TypeError("Unsupported " + fieldName + " field: " + unknownField + ".");
  }
};

const requireIdentifier = (value, fieldName) => {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw new TypeError(fieldName + " must be a non-empty identifier without surrounding whitespace.");
  }
  return value;
};

const requireDescription = (value, fieldName) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(fieldName + " must be a non-empty string.");
  }
  return value.trim();
};

const optionalDescription = (value, fieldName) => {
  if (value === null || value === undefined) {
    return null;
  }
  return requireDescription(value, fieldName);
};

const normalizeJournalLine = (line = {}) => {
  requireObject(line, "journalLine");
  rejectUnknownFields(
    line,
    ["id", "accountId", "direction", "money", "description", "dimensions"],
    "journal line"
  );

  const direction = line.direction;
  if (!Object.values(JOURNAL_LINE_DIRECTIONS).includes(direction)) {
    throw new TypeError("journalLine.direction must be DEBIT or CREDIT.");
  }

  const money = createMoney(line.money);
  if (BigInt(money.amountMinorUnits) <= 0n) {
    throw new RangeError("Journal line amount must be greater than zero.");
  }

  return Object.freeze({
    id: requireIdentifier(line.id, "journalLine.id"),
    accountId: requireIdentifier(line.accountId, "journalLine.accountId"),
    direction,
    money,
    description: optionalDescription(line.description, "journalLine.description"),
    dimensions: createFinancialDimensions(line.dimensions),
  });
};

export const createJournalLine = (line) => normalizeJournalLine(line);

export const createJournalEntry = (input = {}) => {
  requireObject(input, "journalEntry");
  rejectUnknownFields(
    input,
    [
      "id",
      "scope",
      "sourceReference",
      "sourceOccurredAtMs",
      "accountingDate",
      "description",
      "lines",
      "totals",
    ],
    "journal entry"
  );

  const id = requireIdentifier(input.id, "journalEntry.id");
  const description = requireDescription(input.description, "journalEntry.description");
  const context = createFinancialRecordContext({
    scope: input.scope,
    sourceReference: input.sourceReference,
    sourceOccurredAtMs: input.sourceOccurredAtMs,
    accountingDate: input.accountingDate,
  });

  if (context.accountingDate === null) {
    throw new TypeError("journalEntry.accountingDate is required.");
  }
  if (!Array.isArray(input.lines) || input.lines.length < 2) {
    throw new RangeError("A journal entry must contain at least two lines.");
  }

  const lines = input.lines.map(normalizeJournalLine);
  const lineIds = new Set();
  let debitTotal = 0n;
  let creditTotal = 0n;
  let hasDebit = false;
  let hasCredit = false;
  const currency = lines[0].money.currency;

  for (const line of lines) {
    if (lineIds.has(line.id)) {
      throw new RangeError("Journal line IDs must be unique within an entry.");
    }
    lineIds.add(line.id);

    if (line.money.currency !== currency) {
      throw new RangeError("All lines in a journal entry must use the same currency.");
    }

    if (line.direction === JOURNAL_LINE_DIRECTIONS.DEBIT) {
      debitTotal += BigInt(line.money.amountMinorUnits);
      hasDebit = true;
    } else {
      creditTotal += BigInt(line.money.amountMinorUnits);
      hasCredit = true;
    }
  }

  if (!hasDebit || !hasCredit) {
    throw new RangeError("A journal entry must contain at least one debit and one credit line.");
  }
  if (debitTotal !== creditTotal) {
    throw new RangeError("Journal entry is unbalanced: total debits must equal total credits.");
  }

  return Object.freeze({
    id,
    scope: context.scope,
    sourceReference: context.sourceReference,
    sourceOccurredAtMs: context.sourceOccurredAtMs,
    accountingDate: context.accountingDate,
    description,
    lines: Object.freeze(lines),
    totals: Object.freeze({
      currency,
      debitMinorUnits: debitTotal.toString(),
      creditMinorUnits: creditTotal.toString(),
      lineCount: lines.length,
    }),
  });
};

export const calculateLedgerAccountBalances = ({ journalEntries, scope } = {}) => {
  if (!Array.isArray(journalEntries)) {
    throw new TypeError("journalEntries must be an array.");
  }

  const expectedScope = createFinancialScope(scope);
  const seenEntryIds = new Set();
  const balancesByAccount = new Map();

  for (const inputEntry of journalEntries) {
    const entry = createJournalEntry(inputEntry);
    if (seenEntryIds.has(entry.id)) {
      throw new RangeError("Journal entry IDs must be unique within a balance projection.");
    }
    seenEntryIds.add(entry.id);
    assertFinancialScopeMatches(expectedScope, entry.scope);

    for (const line of entry.lines) {
      let balancesByCurrency = balancesByAccount.get(line.accountId);
      if (!balancesByCurrency) {
        balancesByCurrency = new Map();
        balancesByAccount.set(line.accountId, balancesByCurrency);
      }

      let balance = balancesByCurrency.get(line.money.currency);
      if (!balance) {
        balance = { debit: 0n, credit: 0n };
        balancesByCurrency.set(line.money.currency, balance);
      }

      const amount = BigInt(line.money.amountMinorUnits);
      if (line.direction === JOURNAL_LINE_DIRECTIONS.DEBIT) {
        balance.debit += amount;
      } else {
        balance.credit += amount;
      }
    }
  }

  const result = [];
  for (const [accountId, balancesByCurrency] of balancesByAccount) {
    for (const [currency, balance] of balancesByCurrency) {
      result.push(
        Object.freeze({
          accountId,
          currency,
          debitMinorUnits: balance.debit.toString(),
          creditMinorUnits: balance.credit.toString(),
          netDebitMinorUnits: (balance.debit - balance.credit).toString(),
        })
      );
    }
  }

  result.sort((left, right) => {
    if (left.accountId !== right.accountId) {
      return left.accountId < right.accountId ? -1 : 1;
    }
    if (left.currency !== right.currency) {
      return left.currency < right.currency ? -1 : 1;
    }
    return 0;
  });

  return Object.freeze(result);
};