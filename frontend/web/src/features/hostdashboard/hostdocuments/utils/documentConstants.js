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

export const DOCUMENT_UPLOAD_TYPES = Object.freeze({
  "application/pdf": "pdf",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "image/jpeg": "jpg",
  "image/png": "png",
});

export const DOCUMENT_EXTENSION_ALIASES = Object.freeze({ jpeg: "jpg" });

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

export const UPLOAD_TIMEOUT_MS = 120000;

export const MAX_TITLE_LENGTH = 255;

export const MAX_FILE_NAME_LENGTH = 255;

export const MAX_DESCRIPTION_LENGTH = 2000;

export const DOCUMENT_VIEWS = Object.freeze({
  ACTIVE: "active",
  ARCHIVED: "archived",
});

export const DOCUMENT_MANAGE_ACTIONS = Object.freeze({
  ARCHIVE: "archive",
  RESTORE: "restore",
  DELETE: "delete",
});
