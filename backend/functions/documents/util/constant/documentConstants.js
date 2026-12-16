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

export const PROPERTY_ENTITY_TYPE = "property";

export const OWNER_ENTITY_TYPE = "owner";

export const DOCUMENT_ENTITY_TYPES = Object.freeze([PROPERTY_ENTITY_TYPE, OWNER_ENTITY_TYPE]);

export const INLINE_DISPOSITION = "inline";

export const ATTACHMENT_DISPOSITION = "attachment";

export const DOCUMENT_DISPOSITIONS = Object.freeze([INLINE_DISPOSITION, ATTACHMENT_DISPOSITION]);

export const ACTIVE_DOCUMENT_STATUS = "active";

export const ARCHIVED_DOCUMENT_STATUS = "archived";

export const DELETED_DOCUMENT_STATUS = "deleted";

export const DOCUMENT_CREATED_ACTION = "DOCUMENT_CREATED";

export const DOCUMENT_ARCHIVED_ACTION = "DOCUMENT_ARCHIVED";

export const DOCUMENT_UNARCHIVED_ACTION = "DOCUMENT_UNARCHIVED";

export const DOCUMENT_DELETED_ACTION = "DOCUMENT_DELETED";

export const MAX_TITLE_LENGTH = 255;

export const MAX_FILE_NAME_LENGTH = 255;

export const MAX_DESCRIPTION_LENGTH = 2000;

export const MAX_LINKS = 20;

export const MAX_ENTITY_ID_LENGTH = 255;
