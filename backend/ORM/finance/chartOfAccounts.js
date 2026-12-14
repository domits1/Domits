import { assertFinancialScopeMatches, createFinancialScope } from "./domainModel.js";

export const ACCOUNT_CATEGORIES = Object.freeze({
  ASSET: "ASSET",
  LIABILITY: "LIABILITY",
  EQUITY: "EQUITY",
  REVENUE: "REVENUE",
  EXPENSE: "EXPENSE",
});

export const ACCOUNT_NORMAL_BALANCES = Object.freeze({
  DEBIT: "DEBIT",
  CREDIT: "CREDIT",
});

const NORMAL_BALANCE_BY_CATEGORY = Object.freeze({
  [ACCOUNT_CATEGORIES.ASSET]: ACCOUNT_NORMAL_BALANCES.DEBIT,
  [ACCOUNT_CATEGORIES.LIABILITY]: ACCOUNT_NORMAL_BALANCES.CREDIT,
  [ACCOUNT_CATEGORIES.EQUITY]: ACCOUNT_NORMAL_BALANCES.CREDIT,
  [ACCOUNT_CATEGORIES.REVENUE]: ACCOUNT_NORMAL_BALANCES.CREDIT,
  [ACCOUNT_CATEGORIES.EXPENSE]: ACCOUNT_NORMAL_BALANCES.DEBIT,
});

const ALLOWED_ACCOUNT_FIELDS = Object.freeze([
  "id",
  "scope",
  "code",
  "name",
  "category",
  "normalBalance",
  "isContraAccount",
  "parentAccountId",
  "description",
]);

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

const requireAccountCode = (value) => {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw new TypeError("account.code must be a non-empty string without surrounding whitespace.");
  }
  if (value.length > 64) {
    throw new RangeError("account.code must not exceed 64 characters.");
  }
  return value.toUpperCase();
};

const requireName = (value) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError("account.name must be a non-empty string.");
  }
  const normalized = value.trim();
  if (normalized.length > 160) {
    throw new RangeError("account.name must not exceed 160 characters.");
  }
  return normalized;
};

const optionalDescription = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError("account.description must be a non-empty string when supplied.");
  }
  const normalized = value.trim();
  if (normalized.length > 1000) {
    throw new RangeError("account.description must not exceed 1000 characters.");
  }
  return normalized;
};

const optionalIdentifier = (value, fieldName) =>
  value === null || value === undefined ? null : requireIdentifier(value, fieldName);

const requireCategory = (value) => {
  if (!Object.values(ACCOUNT_CATEGORIES).includes(value)) {
    throw new TypeError("account.category must be ASSET, LIABILITY, EQUITY, REVENUE or EXPENSE.");
  }
  return value;
};

const resolveNormalBalance = (category, isContraAccount) => {
  const normalBalance = NORMAL_BALANCE_BY_CATEGORY[category];
  if (!isContraAccount) return normalBalance;
  return normalBalance === ACCOUNT_NORMAL_BALANCES.DEBIT
    ? ACCOUNT_NORMAL_BALANCES.CREDIT
    : ACCOUNT_NORMAL_BALANCES.DEBIT;
};

export const createLedgerAccount = (input = {}) => {
  requireObject(input, "account");
  rejectUnknownFields(input, ALLOWED_ACCOUNT_FIELDS, "account");

  const category = requireCategory(input.category);
  const isContraAccount = input.isContraAccount ?? false;
  if (typeof isContraAccount !== "boolean") {
    throw new TypeError("account.isContraAccount must be a boolean.");
  }
  const normalBalance = resolveNormalBalance(category, isContraAccount);
  if (input.normalBalance !== undefined && input.normalBalance !== normalBalance) {
    throw new TypeError("account.normalBalance must match its category and contra-account flag.");
  }

  return Object.freeze({
    id: requireIdentifier(input.id, "account.id"),
    scope: createFinancialScope(input.scope),
    code: requireAccountCode(input.code),
    name: requireName(input.name),
    category,
    normalBalance,
    isContraAccount,
    parentAccountId: optionalIdentifier(input.parentAccountId, "account.parentAccountId"),
    description: optionalDescription(input.description),
  });
};

const assertAcyclicParents = (accountsById) => {
  const states = new Map();

  for (const accountId of accountsById.keys()) {
    const path = [];
    let currentAccountId = accountId;

    while (currentAccountId !== null && states.get(currentAccountId) !== 2) {
      if (states.get(currentAccountId) === 1) {
        throw new RangeError("Chart of accounts cannot contain parent-account cycles.");
      }

      states.set(currentAccountId, 1);
      path.push(currentAccountId);
      currentAccountId = accountsById.get(currentAccountId).parentAccountId;
    }

    for (const visitedAccountId of path) {
      states.set(visitedAccountId, 2);
    }
  }
};

export const createChartOfAccounts = ({ scope, accounts } = {}) => {
  const normalizedScope = createFinancialScope(scope);
  if (!Array.isArray(accounts)) {
    throw new TypeError("accounts must be an array.");
  }

  const normalizedAccounts = accounts.map((account) => createLedgerAccount(account));
  const accountsById = new Map();
  const accountsByCode = new Map();

  for (const account of normalizedAccounts) {
    assertFinancialScopeMatches(normalizedScope, account.scope);

    if (accountsById.has(account.id)) {
      throw new RangeError("Ledger account IDs must be unique within a chart of accounts.");
    }
    if (accountsByCode.has(account.code)) {
      throw new RangeError("Ledger account codes must be unique within an accounting book.");
    }

    accountsById.set(account.id, account);
    accountsByCode.set(account.code, account.id);
  }

  for (const account of normalizedAccounts) {
    if (account.parentAccountId === null) continue;
    if (account.parentAccountId === account.id) {
      throw new RangeError("A ledger account cannot be its own parent.");
    }
    if (!accountsById.has(account.parentAccountId)) {
      throw new RangeError("Every parent account must exist in the same chart of accounts.");
    }
  }

  assertAcyclicParents(accountsById);

  const sortedAccounts = normalizedAccounts.slice().sort((left, right) => {
    if (left.code !== right.code) return left.code < right.code ? -1 : 1;
    return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
  });

  return Object.freeze({
    scope: normalizedScope,
    accounts: Object.freeze(sortedAccounts),
  });
};

export const assertLedgerAccountsExist = ({ chart, accountIds, scope } = {}) => {
  requireObject(chart, "chart");
  if (!Array.isArray(accountIds)) {
    throw new TypeError("accountIds must be an array.");
  }

  const normalizedChart = createChartOfAccounts(chart);
  const expectedScope = createFinancialScope(scope);
  assertFinancialScopeMatches(expectedScope, normalizedChart.scope);

  const accountIdsInChart = new Set(normalizedChart.accounts.map((account) => account.id));
  for (const accountId of accountIds) {
    const normalizedAccountId = requireIdentifier(accountId, "accountId");
    if (!accountIdsInChart.has(normalizedAccountId)) {
      throw new RangeError("Ledger account does not exist in the supplied accounting book: " + normalizedAccountId + ".");
    }
  }

  return true;
};
