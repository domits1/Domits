import { BadRequestException } from "../../util/exception/badRequestException.js";
import { DOCUMENT_DISPOSITIONS, INLINE_DISPOSITION } from "../../util/constant/documentConstants.js";
import { readCategory, readLink, UUID_PATTERN } from "./documentValidator.js";

const LIST_ACTION = "list";
const LIST_FIELDS = Object.freeze(["action", "category", "entity_type", "entity_id", "archived"]);
const ARCHIVED_ONLY = "true";
const VIEW_URL_ACTION = "view-url";
const VIEW_URL_FIELDS = Object.freeze(["action", "id", "disposition"]);
const CHANGE_FIELDS = Object.freeze(["action", "id"]);

const LIST_QUERY_MESSAGE = "Document list query parameters are invalid.";
const VIEW_URL_QUERY_MESSAGE = "Document view query parameters are invalid.";
const CHANGE_QUERY_MESSAGE = "Document change query parameters are invalid.";
const ARCHIVED_MESSAGE = `archived must be ${ARCHIVED_ONLY}.`;
const ENTITY_PAIR_MESSAGE = "entity_type and entity_id must be given together.";
const DOCUMENT_ID_MESSAGE = "id must be the id of a document, in lower case.";
const DISPOSITION_MESSAGE = `disposition must be ${DOCUMENT_DISPOSITIONS.join(" or ")}.`;

const isAbsent = (value) => value === undefined || value === null;

const assertQueryOf = (query, { action, allowedFields, invalidMessage }) => {
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    throw new BadRequestException(invalidMessage);
  }
  const unknownFields = Object.keys(query).filter((field) => !allowedFields.includes(field));
  if (unknownFields.length > 0) {
    throw new BadRequestException(`Unknown query parameters: ${unknownFields.join(", ")}.`);
  }
  if (query.action !== action) {
    throw new BadRequestException(`action must be ${action}.`);
  }
};

const readEntity = (query) => {
  const hasEntityType = !isAbsent(query.entity_type);
  const hasEntityId = !isAbsent(query.entity_id);
  if (hasEntityType !== hasEntityId) {
    throw new BadRequestException(ENTITY_PAIR_MESSAGE);
  }
  if (!hasEntityType) {
    return null;
  }
  return readLink({ entity_type: query.entity_type, entity_id: query.entity_id });
};

const readDocumentId = (value) => {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) {
    throw new BadRequestException(DOCUMENT_ID_MESSAGE);
  }
  return value;
};

const readDisposition = (value) => {
  if (isAbsent(value)) {
    return INLINE_DISPOSITION;
  }
  if (!DOCUMENT_DISPOSITIONS.includes(value)) {
    throw new BadRequestException(DISPOSITION_MESSAGE);
  }
  return value;
};

const readArchived = (value) => {
  if (isAbsent(value)) {
    return false;
  }
  if (value !== ARCHIVED_ONLY) {
    throw new BadRequestException(ARCHIVED_MESSAGE);
  }
  return true;
};

export const validateListDocumentsQuery = (query = {}) => {
  assertQueryOf(query, { action: LIST_ACTION, allowedFields: LIST_FIELDS, invalidMessage: LIST_QUERY_MESSAGE });
  return {
    category: isAbsent(query.category) ? null : readCategory(query.category),
    entity: readEntity(query),
    archived: readArchived(query.archived),
  };
};

export const validateDocumentChangeQuery = (action, query = {}) => {
  assertQueryOf(query, { action, allowedFields: CHANGE_FIELDS, invalidMessage: CHANGE_QUERY_MESSAGE });
  return { documentId: readDocumentId(query.id) };
};

export const validateViewUrlQuery = (query = {}) => {
  assertQueryOf(query, {
    action: VIEW_URL_ACTION,
    allowedFields: VIEW_URL_FIELDS,
    invalidMessage: VIEW_URL_QUERY_MESSAGE,
  });
  return { documentId: readDocumentId(query.id), disposition: readDisposition(query.disposition) };
};
