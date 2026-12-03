import { BadRequestException } from "../../util/exception/badRequestException.js";
import { readCategory, readLink } from "./documentValidator.js";

const LIST_ACTION = "list";
const ALLOWED_FIELDS = Object.freeze(["action", "category", "entity_type", "entity_id"]);

const QUERY_MESSAGE = "Document list query parameters are invalid.";
const ACTION_MESSAGE = `action must be ${LIST_ACTION}.`;
const ENTITY_PAIR_MESSAGE = "entity_type and entity_id must be given together.";

const isAbsent = (value) => value === undefined || value === null;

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

export const validateListDocumentsQuery = (query = {}) => {
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    throw new BadRequestException(QUERY_MESSAGE);
  }
  const unknownFields = Object.keys(query).filter((field) => !ALLOWED_FIELDS.includes(field));
  if (unknownFields.length > 0) {
    throw new BadRequestException(`Unknown query parameters: ${unknownFields.join(", ")}.`);
  }
  if (query.action !== LIST_ACTION) {
    throw new BadRequestException(ACTION_MESSAGE);
  }
  return {
    category: isAbsent(query.category) ? null : readCategory(query.category),
    entity: readEntity(query),
  };
};
