import { allocateByBasisPoints, parseIntegerMinorUnits } from "./ownerStatementCalculations.js";

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const requireNonEmptyString = (value, field) => {
  if (typeof value !== "string" || value.trim() === "" || value !== value.trim()) {
    throw new TypeError(`${field} must be a non-empty string.`);
  }
};

const freezeDeep = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freezeDeep);
  }
  return value;
};

const toIntegerString = (value, field) => {
  try {
    return parseIntegerMinorUnits(value).toString();
  } catch {
    throw new TypeError(`${field} must be an integer amount in minor currency units.`);
  }
};

const validatePolicy = (policy) => {
  if (!isPlainObject(policy) || !["approved", "provisional"].includes(policy.status)) {
    throw new TypeError("An approved accounting policy or explicit provisional MVP policy is required to calculate an owner statement.");
  }
  requireNonEmptyString(policy.version, "policy.version");
  if (policy.allocationPolicy !== "largest-remainder") {
    throw new TypeError("The approved largest-remainder allocation policy is required.");
  }
  if (!Number.isSafeInteger(policy.fractionDigits) || policy.fractionDigits < 0 || policy.fractionDigits > 6) {
    throw new TypeError("policy.fractionDigits must be between 0 and 6.");
  }
  return policy;
};

const validatePeriod = (period) => {
  if (!isPlainObject(period) || !Number.isSafeInteger(period.startMs) || !Number.isSafeInteger(period.endMs)) {
    throw new TypeError("A valid reporting period is required.");
  }
  if (period.startMs < 0 || period.endMs <= period.startMs) {
    throw new TypeError("The reporting period end must be later than its start.");
  }
};

const validateShares = (shares) => {
  if (!Array.isArray(shares) || shares.length === 0) {
    throw new TypeError("Every statement line must have an explicit ownership allocation.");
  }
  const ownerIds = new Set();
  let total = 0;
  for (const share of shares) {
    if (!isPlainObject(share)) {
      throw new TypeError("Ownership allocations must be objects.");
    }
    requireNonEmptyString(share.ownerId, "share.ownerId");
    if (ownerIds.has(share.ownerId)) {
      throw new TypeError("Ownership allocations must not contain duplicate owners.");
    }
    if (!Number.isSafeInteger(share.ownershipBasisPoints) || share.ownershipBasisPoints < 1 || share.ownershipBasisPoints > 10000) {
      throw new TypeError("Ownership allocations must use basis points between 1 and 10000.");
    }
    ownerIds.add(share.ownerId);
    total += share.ownershipBasisPoints;
  }
  if (total !== 10000) {
    throw new TypeError("Ownership allocations must add up to exactly 10000 basis points.");
  }
};

const validateLine = (line, currency) => {
  if (!isPlainObject(line)) {
    throw new TypeError("Statement lines must be objects.");
  }
  requireNonEmptyString(line.lineId, "line.lineId");
  requireNonEmptyString(line.sourceId, "line.sourceId");
  requireNonEmptyString(line.sourceType, "line.sourceType");
  requireNonEmptyString(line.description, "line.description");
  if (line.currency !== currency) {
    throw new TypeError("Every statement line must use the statement currency.");
  }
  if (line.kind !== "income" && line.kind !== "deduction") {
    throw new TypeError("Statement line kind must be income or deduction.");
  }
  const amountMinorUnits = toIntegerString(line.amountMinorUnits, "line.amountMinorUnits");
  if (BigInt(amountMinorUnits) < 0n) {
    throw new TypeError("Statement line amounts must be non-negative; use the line kind to determine their effect.");
  }
  validateShares(line.ownershipShares);
  return { ...line, amountMinorUnits };
};

export const calculateOwnerStatementDraft = ({
  ownerId,
  period,
  currency,
  policy,
  generatedAtMs,
  lines,
}) => {
  requireNonEmptyString(ownerId, "ownerId");
  requireNonEmptyString(currency, "currency");
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new TypeError("currency must be an uppercase ISO 4217 code.");
  }
  if (!Number.isSafeInteger(generatedAtMs) || generatedAtMs < 0) {
    throw new TypeError("generatedAtMs must be a non-negative integer timestamp.");
  }
  validatePeriod(period);
  validatePolicy(policy);
  if (!Array.isArray(lines)) {
    throw new TypeError("Canonical statement lines must be provided as an array.");
  }

  const lineIds = new Set();
  let incomeMinorUnits = 0n;
  let deductionMinorUnits = 0n;
  const statementLines = lines.map((input) => {
    const line = validateLine(input, currency);
    if (lineIds.has(line.lineId)) {
      throw new TypeError("Statement line IDs must be unique.");
    }
    lineIds.add(line.lineId);
    const allocation = allocateByBasisPoints(
      line.amountMinorUnits,
      line.ownershipShares,
      { allocationPolicy: policy.allocationPolicy }
    ).find((share) => share.ownerId === ownerId);
    if (!allocation) {
      return null;
    }
    if (line.kind === "income") {
      incomeMinorUnits += allocation.amountMinorUnits;
    } else {
      deductionMinorUnits += allocation.amountMinorUnits;
    }
    return {
      lineId: line.lineId,
      source: { id: line.sourceId, type: line.sourceType },
      description: line.description,
      kind: line.kind,
      currency,
      amountMinorUnits: allocation.amountMinorUnits.toString(),
      ownershipBasisPoints: allocation.ownershipBasisPoints,
    };
  }).filter(Boolean);

  const snapshot = {
    snapshotType: "owner-statement-draft",
    snapshotVersion: 1,
    ownerId,
    period: { startMs: period.startMs, endMs: period.endMs },
    currency,
    fractionDigits: policy.fractionDigits,
    policyVersion: policy.version,
    generatedAtMs,
    lines: statementLines,
    totals: {
      incomeMinorUnits: incomeMinorUnits.toString(),
      deductionsMinorUnits: deductionMinorUnits.toString(),
      netMinorUnits: (incomeMinorUnits - deductionMinorUnits).toString(),
    },
    status: "draft",
  };

  return freezeDeep(snapshot);
};
