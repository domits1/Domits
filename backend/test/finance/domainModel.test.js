import { describe, expect, it, test } from "@jest/globals";
import {
  ACCOUNTING_BOOK_TYPES,
  assertAccountingHierarchy,
  assertFinancialScopeMatches,
  createAccountingBook,
  createAccountingOrganization,
  createFinancialDimensions,
  createFinancialRecordContext,
  createFinancialScope,
  createFinancialSourceReference,
  createLegalEntity,
  createMoney,
} from "../../ORM/finance/domainModel.js";

const makeHierarchy = () => {
  const organization = createAccountingOrganization({ id: "org-1", name: "Domits Group" });
  const legalEntity = createLegalEntity({
    id: "entity-1",
    organizationId: organization.id,
    name: "Domits Netherlands B.V.",
    countryCode: "nl",
  });
  const trustBook = createAccountingBook({
    id: "book-trust",
    organizationId: organization.id,
    legalEntityId: legalEntity.id,
    name: "Client funds",
    bookType: ACCOUNTING_BOOK_TYPES.TRUST,
  });
  const operatingBook = createAccountingBook({
    id: "book-operating",
    organizationId: organization.id,
    legalEntityId: legalEntity.id,
    name: "Operating",
    bookType: ACCOUNTING_BOOK_TYPES.OPERATING,
  });
  return { organization, legalEntity, trustBook, operatingBook };
};

describe("accounting organization and legal-entity scope", () => {
  it("normalizes names and country codes while preserving opaque identifiers", () => {
    const organization = createAccountingOrganization({ id: "org:one", name: "  Domits Group  " });
    const legalEntity = createLegalEntity({
      id: "entity-1",
      organizationId: organization.id,
      name: "  Domits Netherlands B.V.  ",
      countryCode: "nl",
    });

    expect(organization).toEqual({ id: "org:one", name: "Domits Group" });
    expect(legalEntity).toEqual({
      id: "entity-1",
      organizationId: "org:one",
      name: "Domits Netherlands B.V.",
      countryCode: "NL",
    });
  });

  test.each([
    [{ id: "", name: "Org" }, "organization.id"],
    [{ id: "org-1", name: "   " }, "organization.name"],
  ])("rejects invalid organization input", (input) => {
    expect(() => createAccountingOrganization(input)).toThrow(TypeError);
  });

  it("requires a two-letter country-code shape", () => {
    expect(
      () =>
        createLegalEntity({
          id: "entity-1",
          organizationId: "org-1",
          name: "Entity",
          countryCode: "EURO",
        })
    ).toThrow("two-letter country code");
  });

  it("keeps trust and operating books explicitly distinct", () => {
    const { organization, legalEntity, trustBook, operatingBook } = makeHierarchy();

    expect(trustBook.bookType).toBe("TRUST");
    expect(operatingBook.bookType).toBe("OPERATING");
    expect(assertAccountingHierarchy({ organization, legalEntity, book: trustBook })).toBe(true);
    expect(assertAccountingHierarchy({ organization, legalEntity, book: operatingBook })).toBe(true);
  });

  it("rejects a legal entity attached to another organization", () => {
    const { legalEntity, trustBook } = makeHierarchy();
    const otherOrganization = createAccountingOrganization({ id: "org-2", name: "Other" });

    expect(() =>
      assertAccountingHierarchy({
        organization: otherOrganization,
        legalEntity,
        book: trustBook,
      })
    ).toThrow("legal entity must belong");
  });

  it("rejects a book attached to another legal entity", () => {
    const { organization, trustBook } = makeHierarchy();
    const otherLegalEntity = createLegalEntity({
      id: "entity-2",
      organizationId: organization.id,
      name: "Other entity",
      countryCode: "NL",
    });

    expect(() =>
      assertAccountingHierarchy({
        organization,
        legalEntity: otherLegalEntity,
        book: trustBook,
      })
    ).toThrow("accounting book must belong to the supplied legal entity");
  });

  it("rejects unsupported accounting book types", () => {
    expect(() =>
      createAccountingBook({
        id: "book-1",
        organizationId: "org-1",
        legalEntityId: "entity-1",
        name: "Other",
        bookType: "MIXED",
      })
    ).toThrow("bookType must be TRUST or OPERATING");
  });
});

describe("financial scope", () => {
  it("requires an organization, legal entity and accounting book", () => {
    expect(
      createFinancialScope({
        organizationId: "org-1",
        legalEntityId: "entity-1",
        accountingBookId: "book-1",
      })
    ).toEqual({
      organizationId: "org-1",
      legalEntityId: "entity-1",
      accountingBookId: "book-1",
    });
    expect(() => createFinancialScope({ organizationId: "org-1" })).toThrow(TypeError);
  });

  it("accepts identical scopes", () => {
    const scope = {
      organizationId: "org-1",
      legalEntityId: "entity-1",
      accountingBookId: "book-1",
    };
    expect(assertFinancialScopeMatches(scope, { ...scope })).toBe(true);
  });

  test.each(["organizationId", "legalEntityId", "accountingBookId"])(
    "rejects a scope with a different %s",
    (field) => {
      const expected = {
        organizationId: "org-1",
        legalEntityId: "entity-1",
        accountingBookId: "book-1",
      };
      expect(() => assertFinancialScopeMatches(expected, { ...expected, [field]: "other" })).toThrow(
        "Financial scope mismatch"
      );
    }
  );
});

describe("financial money", () => {
  test.each([
    ["EUR", "1250", "EUR", 2],
    ["JPY", 125, "JPY", 0],
    ["BHD", 1234n, "BHD", 3],
  ])("creates an exact %s money value", (currency, amountMinorUnits, expectedCurrency, fractionDigits) => {
    expect(createMoney({ amountMinorUnits, currency })).toEqual({
      amountMinorUnits: String(amountMinorUnits),
      currency: expectedCurrency,
      fractionDigits,
    });
  });

  it("accepts signed amounts for adjustments", () => {
    expect(createMoney({ amountMinorUnits: "-125", currency: "EUR" }).amountMinorUnits).toBe("-125");
  });

  test.each(["1.25", "1e2", "01", " 12", "12 "])("rejects non-integer minor-unit input %s", (amountMinorUnits) => {
    expect(() => createMoney({ amountMinorUnits, currency: "EUR" })).toThrow(TypeError);
  });

  it("rejects unsafe number amounts", () => {
    expect(() => createMoney({ amountMinorUnits: Number.MAX_SAFE_INTEGER + 1, currency: "EUR" })).toThrow(
      TypeError
    );
  });

  it("rejects values outside the persisted BIGINT range", () => {
    expect(() => createMoney({ amountMinorUnits: "9223372036854775808", currency: "EUR" })).toThrow(RangeError);
  });

  it("rejects unsupported currency codes", () => {
    expect(() => createMoney({ amountMinorUnits: "100", currency: "EURO" })).toThrow(TypeError);
  });

  it("normalizes valid currency codes", () => {
    expect(createMoney({ amountMinorUnits: "100", currency: " eur " }).currency).toBe("EUR");
  });
});

describe("financial source references and dimensions", () => {
  it("requires a typed source reference and allows an external event id", () => {
    expect(
      createFinancialSourceReference({
        sourceSystem: "STRIPE",
        sourceType: "REFUND",
        sourceId: "re_123",
        sourceEventId: "evt_456",
      })
    ).toEqual({
      sourceSystem: "STRIPE",
      sourceType: "REFUND",
      sourceId: "re_123",
      sourceEventId: "evt_456",
    });
    expect(() => createFinancialSourceReference({ sourceSystem: "STRIPE", sourceId: "re_123" })).toThrow(
      TypeError
    );
  });

  it("returns a stable set of nullable financial dimensions", () => {
    expect(createFinancialDimensions({ ownerId: "owner-1", propertyId: "property-1" })).toEqual({
      ownerId: "owner-1",
      propertyId: "property-1",
      reservationId: null,
      guestId: null,
      vendorId: null,
      managementAgreementId: null,
      taxJurisdictionId: null,
      paymentProvider: null,
    });
  });

  it("rejects unknown dimension names and blank identifiers", () => {
    expect(() => createFinancialDimensions({ propietyId: "property-1" })).toThrow("Unsupported financial dimension");
    expect(() => createFinancialDimensions({ propertyId: " " })).toThrow(TypeError);
  });
});

describe("financial record context", () => {
  it("keeps source time and accounting date independent", () => {
    const { organization, legalEntity, trustBook } = makeHierarchy();
    const context = createFinancialRecordContext({
      scope: {
        organizationId: organization.id,
        legalEntityId: legalEntity.id,
        accountingBookId: trustBook.id,
      },
      sourceReference: {
        sourceSystem: "DOMITS",
        sourceType: "BOOKING",
        sourceId: "booking-1",
      },
      dimensions: { ownerId: "owner-1", propertyId: "property-1", reservationId: "booking-1" },
      sourceOccurredAtMs: 1760000000000,
      accountingDate: "2024-02-29",
    });

    expect(context.sourceOccurredAtMs).toBe(1760000000000);
    expect(context.accountingDate).toBe("2024-02-29");
  });

  it("allows source time and accounting date to remain independently absent", () => {
    const context = createFinancialRecordContext({
      scope: { organizationId: "org-1", legalEntityId: "entity-1", accountingBookId: "book-1" },
      sourceReference: { sourceSystem: "MANUAL", sourceType: "ADJUSTMENT", sourceId: "adj-1" },
    });

    expect(context.sourceOccurredAtMs).toBeNull();
    expect(context.accountingDate).toBeNull();
  });

  it("rejects invalid timestamps and calendar dates", () => {
    const base = {
      scope: { organizationId: "org-1", legalEntityId: "entity-1", accountingBookId: "book-1" },
      sourceReference: { sourceSystem: "MANUAL", sourceType: "ADJUSTMENT", sourceId: "adj-1" },
    };
    expect(() => createFinancialRecordContext({ ...base, sourceOccurredAtMs: -1 })).toThrow(TypeError);
    expect(() => createFinancialRecordContext({ ...base, accountingDate: "2025-02-29" })).toThrow(TypeError);
    expect(() => createFinancialRecordContext({ ...base, accountingDate: "2026-2-7" })).toThrow(TypeError);
  });
});
