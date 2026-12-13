import { BadRequestException } from "../../util/exception/badRequestException.js";
import { isAllowedExtension } from "./uploadValidator.js";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
  DOCUMENT_ENTITY_TYPES,
  MAX_DESCRIPTION_LENGTH,
  MAX_ENTITY_ID_LENGTH,
  MAX_FILE_NAME_LENGTH,
  MAX_LINKS,
  MAX_TITLE_LENGTH,
  OWNER_ENTITY_TYPE,
} from "../../util/constant/documentConstants.js";

const WRITABLE_FIELDS = Object.freeze([
  "key",
  "file_name",
  "category",
  "title",
  "description",
  "issue_date",
  "expiration_date",
  "links",
]);
const LINK_FIELDS = Object.freeze(["entity_type", "entity_id"]);

const DOCUMENT_FOLDER = "documents";
const KEY_FILE_PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([a-z]+)$/;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PATH_SEPARATORS = Object.freeze(["/", "\\"]);
const LAST_ASCII_CONTROL_CODE = 0x1f;
const DELETE_CODE = 0x7f;
const MULTILINE_TEXT_CONTROL_CHARACTERS = Object.freeze(["\t", "\n", "\r"]);

const BODY_MESSAGE = "Request body must be a JSON object.";
const KEY_MESSAGE =
  "key must be the key that upload-url returned to you. Request a new upload link and upload the file again.";
const FILE_NAME_MESSAGE = `file_name is required: 1 to ${MAX_FILE_NAME_LENGTH} characters, without / or \\ or control characters.`;
const CATEGORY_MESSAGE = `category must be one of: ${DOCUMENT_CATEGORIES.join(", ")}.`;
const TITLE_MESSAGE = `title must be 1 to ${MAX_TITLE_LENGTH} characters, without control characters.`;
const DESCRIPTION_MESSAGE = `description must be text of at most ${MAX_DESCRIPTION_LENGTH} characters, without control characters other than tabs and line breaks.`;
const DATE_ORDER_MESSAGE = "expiration_date cannot be before issue_date.";
const LINKS_MESSAGE = `links must be a list of at most ${MAX_LINKS} links.`;
const LINK_MESSAGE = `Each link needs an entity_type of ${DOCUMENT_ENTITY_TYPES.join(" or ")} and an entity_id of 1 to ${MAX_ENTITY_ID_LENGTH} characters.`;
const OWNER_ID_MESSAGE = "An owner link needs the id of the owner, in lower case.";
const DUPLICATE_LINK_MESSAGE = "Each link can only be given once.";

const isPlainObject = (value) => Object.prototype.toString.call(value) === "[object Object]";
const isAbsent = (value) => value === undefined || value === null;
const characterCount = (value) => [...value].length;

const isControlCharacter = (character) => {
  const code = character.codePointAt(0);
  return code <= LAST_ASCII_CONTROL_CODE || code === DELETE_CODE;
};

const containsControlCharacter = (value, allowedControlCharacters = []) =>
  [...value].some((character) => isControlCharacter(character) && !allowedControlCharacters.includes(character));

const assertKnownFields = (object, knownFields) => {
  const unknownFields = Object.keys(object).filter((field) => !knownFields.includes(field));
  if (unknownFields.length > 0) {
    throw new BadRequestException(`Unknown or read-only fields: ${unknownFields.join(", ")}.`);
  }
};

const readVersionId = (key, hostId) => {
  const hostFolder = `${DOCUMENT_FOLDER}/${hostId}/`;
  const isHostKey = typeof key === "string" && key.startsWith(hostFolder);
  const match = isHostKey ? KEY_FILE_PATTERN.exec(key.slice(hostFolder.length)) : null;
  if (!match || !isAllowedExtension(match[2])) {
    throw new BadRequestException(KEY_MESSAGE);
  }
  return match[1];
};

const readFileName = (value) => {
  const fileName = typeof value === "string" ? value.trim() : "";
  const length = characterCount(fileName);
  const hasForbiddenCharacter = [...fileName].some(
    (character) => PATH_SEPARATORS.includes(character) || isControlCharacter(character)
  );
  if (length === 0 || length > MAX_FILE_NAME_LENGTH || hasForbiddenCharacter) {
    throw new BadRequestException(FILE_NAME_MESSAGE);
  }
  return fileName;
};

export const readCategory = (value) => {
  if (!DOCUMENT_CATEGORIES.includes(value)) {
    throw new BadRequestException(CATEGORY_MESSAGE);
  }
  return value;
};

const readTitle = (value, fileName) => {
  if (isAbsent(value)) {
    return fileName;
  }
  const title = typeof value === "string" ? value.trim() : "";
  const length = characterCount(title);
  if (length === 0 || length > MAX_TITLE_LENGTH || containsControlCharacter(title)) {
    throw new BadRequestException(TITLE_MESSAGE);
  }
  return title;
};

const readDescription = (value) => {
  if (isAbsent(value)) {
    return null;
  }
  const isDescription =
    typeof value === "string" &&
    characterCount(value) <= MAX_DESCRIPTION_LENGTH &&
    !containsControlCharacter(value, MULTILINE_TEXT_CONTROL_CHARACTERS);
  if (!isDescription) {
    throw new BadRequestException(DESCRIPTION_MESSAGE);
  }
  return value;
};

const readDate = (value, field) => {
  if (isAbsent(value)) {
    return null;
  }
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new BadRequestException(`${field} must be a date in epoch milliseconds.`);
  }
  return value;
};

export const readLink = (link) => {
  if (!isPlainObject(link)) {
    throw new BadRequestException(LINK_MESSAGE);
  }
  assertKnownFields(link, LINK_FIELDS);
  const { entity_type: entityType, entity_id: entityId } = link;
  const hasEntityId =
    typeof entityId === "string" && entityId !== "" && characterCount(entityId) <= MAX_ENTITY_ID_LENGTH;
  if (!DOCUMENT_ENTITY_TYPES.includes(entityType) || !hasEntityId) {
    throw new BadRequestException(LINK_MESSAGE);
  }
  if (entityType === OWNER_ENTITY_TYPE && !UUID_PATTERN.test(entityId)) {
    throw new BadRequestException(OWNER_ID_MESSAGE);
  }
  return { entity_type: entityType, entity_id: entityId };
};

const readLinks = (value) => {
  if (isAbsent(value)) {
    return [];
  }
  if (!Array.isArray(value) || value.length > MAX_LINKS) {
    throw new BadRequestException(LINKS_MESSAGE);
  }
  const links = value.map(readLink);
  const distinctLinks = new Set(links.map((link) => `${link.entity_type}/${link.entity_id}`));
  if (distinctLinks.size !== links.length) {
    throw new BadRequestException(DUPLICATE_LINK_MESSAGE);
  }
  return links;
};

export const validateCreateDocument = (body, hostId) => {
  if (!isPlainObject(body)) {
    throw new BadRequestException(BODY_MESSAGE);
  }
  assertKnownFields(body, WRITABLE_FIELDS);
  const versionId = readVersionId(body.key, hostId);
  const fileName = readFileName(body.file_name);
  const category = readCategory(body.category);
  const title = readTitle(body.title, fileName);
  const description = readDescription(body.description);
  const issueDate = readDate(body.issue_date, "issue_date");
  const expirationDate = readDate(body.expiration_date, "expiration_date");
  if (issueDate !== null && expirationDate !== null && expirationDate < issueDate) {
    throw new BadRequestException(DATE_ORDER_MESSAGE);
  }
  if (CATEGORIES_REQUIRING_EXPIRATION_DATE.includes(category) && expirationDate === null) {
    throw new BadRequestException(`expiration_date is required for the category ${category}.`);
  }
  return {
    key: body.key,
    version_id: versionId,
    file_name: fileName,
    category,
    title,
    description,
    issue_date: issueDate,
    expiration_date: expirationDate,
    links: readLinks(body.links),
  };
};
