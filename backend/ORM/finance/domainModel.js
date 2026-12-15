import { getCurrencyFractionDigits } from "../money/currencyAmount.js";

const MIN_MINOR_UNITS = -(2n ** 63n);
const MAX_MINOR_UNITS = 2n ** 63n - 1n;
const DIMENSION_FIELDS = Object.freeze([
  "ownerId",
  "propertyId",
  "reservationId",
  "guestId",
  "vendorId",
  "managementAgreementId",
  "taxJurisdictionId",
  "paymentProvider",
]);
const currencyPrecisionByCode = new Map();

export const ACCOUNTING_BOOK_TYPES = Object.freeze({
  TRUST: "TRUST",
  OPERATING: "OPERATING",
});

export const requireObject = (value, fieldName) => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(fieldName + " must be an object.");
  }
  return value;
};

export const requireIdentifier = (value, fieldName, requirement = "a non-empty string") => {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw new TypeError(fieldName + " must be " + requirement + ".");
  }
  return value;
};

export const rejectUnknownFields = (value, allowedFields, fieldName) => {
  const unknownField = Object.keys(value).find((field) => !allowedFields.includes(field));
  if (unknownField) {
    throw new TypeError("Unsupported " + fieldName + " field: " + unknownField + ".");
  }
};

const requireName = (value, fieldName) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(fieldName + " must be a non-empty string.");
  }
  return value.trim();
};

const currencyPrecisionOf = (currency) => {
  const currencyCode = typeof currency === "string" ? currency.trim().toUpperCase() : "";
  if (!currencyPrecisionByCode.has(currencyCode)) {
    currencyPrecisionByCode.set(currencyCode, getCurrencyFractionDigits(currencyCode));
  }
  return { currency: currencyCode, fractionDigits: currencyPrecisionByCode.get(currencyCode) };
};

const parseMinorUnits = (value) => {
  let amount;
  if (typeof value === "bigint") {
    amount = value;
  } else if (typeof value === "number" && Number.isSafeInteger(value)) {
    amount = BigInt(value);
  } else if (typeof value === "string" && /^-?(0|[1-9]\d*)$/.test(value)) {
    amount = BigInt(value);
  } else {
    throw new TypeError("amountMinorUnits must be a bigint, safe integer, or integer string.");
  }

  if (amount < MIN_MINOR_UNITS || amount > MAX_MINOR_UNITS) {
    throw new RangeError("amountMinorUnits exceeds the signed BIGINT range.");
  }
  return amount.toString();
};

export const optionalIdentifier = (value, fieldName) =>
  value === null || value === undefined ? null : requireIdentifier(value, fieldName);

const optionalTimestamp = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError("sourceOccurredAtMs must be a non-negative safe integer.");
  }
  return value;
};

const isLeapYear = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const requireAccountingDate = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new TypeError("accountingDate must be an ISO calendar date (YYYY-MM-DD).");
  }

  const [year, month, day] = value.split("-").map(Number);
  const daysInMonth = [
    31,
    isLeapYear(year) ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1]) {
    throw new TypeError("accountingDate must be a valid calendar date.");
  }
  return value;
};

export const createAccountingOrganization = ({ id, name } = {}) =>
  Object.freeze({
    id: requireIdentifier(id, "organization.id"),
    name: requireName(name, "organization.name"),
  });

export const createLegalEntity = ({ id, organizationId, name, countryCode } = {}) => {
  const normalizedCountryCode = typeof countryCode === "string" ? countryCode.trim().toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(normalizedCountryCode)) {
    throw new TypeError("legalEntity.countryCode must be a two-letter country code.");
  }
  return Object.freeze({
    id: requireIdentifier(id, "legalEntity.id"),
    organizationId: requireIdentifier(organizationId, "legalEntity.organizationId"),
    name: requireName(name, "legalEntity.name"),
    countryCode: normalizedCountryCode,
  });
};

export const createAccountingBook = ({ id, organizationId, legalEntityId, name, bookType } = {}) => {
  if (!Object.values(ACCOUNTING_BOOK_TYPES).includes(bookType)) {
    throw new TypeError("bookType must be TRUST or OPERATING.");
  }
  return Object.freeze({
    id: requireIdentifier(id, "accountingBook.id"),
    organizationId: requireIdentifier(organizationId, "accountingBook.organizationId"),
    legalEntityId: requireIdentifier(legalEntityId, "accountingBook.legalEntityId"),
    name: requireName(name, "accountingBook.name"),
    bookType,
  });
};

export const assertAccountingHierarchy = ({ organization, legalEntity, book } = {}) => {
  requireObject(organization, "organization");
  requireObject(legalEntity, "legalEntity");
  requireObject(book, "book");

  const organizationId = requireIdentifier(organization.id, "organization.id");
  const legalEntityId = requireIdentifier(legalEntity.id, "legalEntity.id");
  if (requireIdentifier(legalEntity.organizationId, "legalEntity.organizationId") !== organizationId) {
    throw new RangeError("The legal entity must belong to the supplied accounting organization.");
  }
  if (requireIdentifier(book.organizationId, "book.organizationId") !== organizationId) {
    throw new RangeError("The accounting book must belong to the supplied accounting organization.");
  }
  if (requireIdentifier(book.legalEntityId, "book.legalEntityId") !== legalEntityId) {
    throw new RangeError("The accounting book must belong to the supplied legal entity.");
  }
  return true;
};

export const createFinancialScope = ({ organizationId, legalEntityId, accountingBookId } = {}) =>
  Object.freeze({
    organizationId: requireIdentifier(organizationId, "scope.organizationId"),
    legalEntityId: requireIdentifier(legalEntityId, "scope.legalEntityId"),
    accountingBookId: requireIdentifier(accountingBookId, "scope.accountingBookId"),
  });

export const assertFinancialScopeMatches = (expectedScope, candidateScope) => {
  const expected = createFinancialScope(expectedScope);
  const candidate = createFinancialScope(candidateScope);
  for (const field of ["organizationId", "legalEntityId", "accountingBookId"]) {
    if (expected[field] !== candidate[field]) {
      throw new RangeError("Financial scope mismatch: " + field + " must match.");
    }
  }
  return true;
};

export const createMoney = ({ amountMinorUnits, currency } = {}) => {
  const { currency: currencyCode, fractionDigits } = currencyPrecisionOf(currency);
  return Object.freeze({
    amountMinorUnits: parseMinorUnits(amountMinorUnits),
    currency: currencyCode,
    fractionDigits,
  });
};

export const createFinancialSourceReference = (
  { sourceSystem, sourceType, sourceId, sourceEventId = null } = {}
) =>
  Object.freeze({
    sourceSystem: requireIdentifier(sourceSystem, "sourceReference.sourceSystem"),
    sourceType: requireIdentifier(sourceType, "sourceReference.sourceType"),
    sourceId: requireIdentifier(sourceId, "sourceReference.sourceId"),
    sourceEventId: optionalIdentifier(sourceEventId, "sourceReference.sourceEventId"),
  });

export const createFinancialDimensions = (dimensions = {}) => {
  requireObject(dimensions, "dimensions");
  const unknownFields = Object.keys(dimensions).filter((field) => !DIMENSION_FIELDS.includes(field));
  if (unknownFields.length > 0) {
    throw new TypeError("Unsupported financial dimension: " + unknownFields[0] + ".");
  }

  return Object.freeze(
    Object.fromEntries(
      DIMENSION_FIELDS.map((field) => [field, optionalIdentifier(dimensions[field], "dimensions." + field)])
    )
  );
};

export const createFinancialRecordContext = (
  { scope, sourceReference, dimensions = {}, sourceOccurredAtMs = null, accountingDate = null } = {}
) =>
  Object.freeze({
    scope: createFinancialScope(scope),
    sourceReference: createFinancialSourceReference(sourceReference),
    dimensions: createFinancialDimensions(dimensions),
    sourceOccurredAtMs: optionalTimestamp(sourceOccurredAtMs),
    accountingDate: requireAccountingDate(accountingDate),
  });
