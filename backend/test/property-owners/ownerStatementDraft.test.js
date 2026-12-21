const { calculateOwnerStatementDraft } = require("../../functions/property-owners/business/service/ownerStatementDraft.js");

const POLICY = {
  status: "approved",
  version: "owner-policy-1",
  fractionDigits: 2,
  allocationPolicy: "largest-remainder",
};

const PERIOD = { startMs: 1000, endMs: 2000 };

const line = (overrides = {}) => ({
  lineId: "line-1",
  sourceId: "booking-1",
  sourceType: "booking",
  description: "Accommodation",
  kind: "income",
  currency: "EUR",
  amountMinorUnits: "10001",
  ownershipShares: [
    { ownerId: "owner-a", ownershipBasisPoints: 6000 },
    { ownerId: "owner-b", ownershipBasisPoints: 4000 },
  ],
  ...overrides,
});

const calculate = (overrides = {}) =>
  calculateOwnerStatementDraft({
    ownerId: "owner-a",
    period: PERIOD,
    currency: "EUR",
    policy: POLICY,
    generatedAtMs: 3000,
    lines: [line()],
    ...overrides,
  });

describe("calculateOwnerStatementDraft", () => {
  test("creates a deterministic draft using exact minor-unit allocation", () => {
    const result = calculate();
    expect(result.totals).toEqual({
      incomeMinorUnits: "6001",
      deductionsMinorUnits: "0",
      netMinorUnits: "6001",
    });
    expect(result.lines[0]).toMatchObject({
      lineId: "line-1",
      amountMinorUnits: "6001",
      ownershipBasisPoints: 6000,
      source: { id: "booking-1", type: "booking" },
    });
    expect(result).toMatchObject({
      snapshotType: "owner-statement-draft",
      snapshotVersion: 1,
      status: "draft",
      policyVersion: "owner-policy-1",
    });
  });

  test("subtracts explicitly classified deductions and ignores other owners' allocations", () => {
    const result = calculate({
      lines: [
        line(),
        line({
          lineId: "expense-1",
          sourceId: "expense-source-1",
          sourceType: "approved-expense",
          kind: "deduction",
          amountMinorUnits: "2500",
        }),
      ],
    });
    expect(result.totals).toEqual({
      incomeMinorUnits: "6001",
      deductionsMinorUnits: "1500",
      netMinorUnits: "4501",
    });
    expect(result.lines).toHaveLength(2);
  });

  test("returns an empty draft for an owner with no allocated lines", () => {
    const result = calculate({ ownerId: "owner-c" });
    expect(result.lines).toEqual([]);
    expect(result.totals.netMinorUnits).toBe("0");
  });

  test("does not mutate source lines and deeply freezes the snapshot", () => {
    const sourceLine = line();
    const result = calculate({ lines: [sourceLine] });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.lines)).toBe(true);
    expect(Object.isFrozen(result.lines[0].source)).toBe(true);
    expect(Object.isFrozen(sourceLine)).toBe(false);
  });

  test("accepts an explicitly provisional MVP policy", () => {
    const result = calculate({ policy: { ...POLICY, status: "provisional", version: "owner-statement-mvp-v1" } });
    expect(result.policyVersion).toBe("owner-statement-mvp-v1");
  });

  test("requires an approved or explicitly provisional policy", () => {
    expect(() => calculate({ policy: { ...POLICY, status: "draft" } })).toThrow("approved accounting policy");
    expect(() => calculate({ policy: null })).toThrow("approved accounting policy");
  });

  test("rejects mixed currencies and negative line amounts", () => {
    expect(() => calculate({ lines: [line({ currency: "USD" })] })).toThrow("statement currency");
    expect(() => calculate({ lines: [line({ amountMinorUnits: "-1" })] })).toThrow("non-negative");
  });

  test("rejects duplicate line IDs and invalid ownership allocations", () => {
    expect(() => calculate({ lines: [line(), line()] })).toThrow("unique");
    expect(() =>
      calculate({ lines: [line({ ownershipShares: [{ ownerId: "owner-a", ownershipBasisPoints: 9999 }] })] })
    ).toThrow("exactly 10000");
  });

  test("rejects incomplete source references and invalid periods", () => {
    expect(() => calculate({ lines: [line({ sourceId: "" })] })).toThrow("sourceId");
    expect(() => calculate({ period: { startMs: 2000, endMs: 1000 } })).toThrow("later than its start");
  });

  test("requires explicit policy version, precision and allocation rule", () => {
    expect(() => calculate({ policy: { ...POLICY, version: "" } })).toThrow("policy.version");
    expect(() => calculate({ policy: { ...POLICY, fractionDigits: 7 } })).toThrow("fractionDigits");
    expect(() => calculate({ policy: { ...POLICY, allocationPolicy: "proportional" } })).toThrow("allocation policy");
  });
});
