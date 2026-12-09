export const EXPIRING_SOON_DAYS = 30;

export const DOCUMENT_DISPLAY_STATUSES = Object.freeze({
  ACTIVE: "active",
  EXPIRING_SOON: "expiringSoon",
  EXPIRED: "expired",
});

export const ALL_DOCUMENTS_TAB = "all";

export const DOCUMENT_TABS = Object.freeze([
  ALL_DOCUMENTS_TAB,
  DOCUMENT_DISPLAY_STATUSES.ACTIVE,
  DOCUMENT_DISPLAY_STATUSES.EXPIRING_SOON,
  DOCUMENT_DISPLAY_STATUSES.EXPIRED,
]);

export const PROPERTY_ENTITY_TYPE = "property";

export const OWNER_ENTITY_TYPE = "owner";

export const DOCUMENT_CATEGORIES = Object.freeze([
  "ownership_property",
  "agreements_contracts",
  "financial_documents",
  "tax_legal",
  "insurance",
  "maintenance_inspections",
  "compliance_safety",
  "identity_verification",
  "property_information",
  "other_documents",
]);

export const CATEGORIES_REQUIRING_EXPIRATION_DATE = Object.freeze(["agreements_contracts"]);

export const DOCUMENT_DISPOSITIONS = Object.freeze({
  INLINE: "inline",
  ATTACHMENT: "attachment",
});
