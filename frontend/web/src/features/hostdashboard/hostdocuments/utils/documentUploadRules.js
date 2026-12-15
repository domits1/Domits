import { dateInputToUtcMidnight } from "../../hostowners/utils/utcDate";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
  DOCUMENT_EXTENSION_ALIASES,
  DOCUMENT_UPLOAD_TYPES,
  MAX_DESCRIPTION_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_FILE_NAME_LENGTH,
  MAX_TITLE_LENGTH,
  OWNER_ENTITY_TYPE,
  PROPERTY_ENTITY_TYPE,
} from "./documentConstants";

const EXTENSION_SEPARATOR = ".";

const isFilledIn = (value) => typeof value === "string" && value.trim() !== "";

const filledInText = (value) => (isFilledIn(value) ? value.trim() : null);

const characterCount = (value) => [...(filledInText(value) ?? "")].length;

const timestampOf = (value) => (isFilledIn(value) ? dateInputToUtcMidnight(value.trim()) : null);

const extensionOf = (name) => {
  const text = typeof name === "string" ? name : "";
  const separatorIndex = text.lastIndexOf(EXTENSION_SEPARATOR);
  return separatorIndex === -1 ? "" : text.slice(separatorIndex + 1).toLowerCase();
};

const typeForExtension = (extension) => {
  const allowedExtension = Object.hasOwn(DOCUMENT_EXTENSION_ALIASES, extension)
    ? DOCUMENT_EXTENSION_ALIASES[extension]
    : extension;
  const match = Object.entries(DOCUMENT_UPLOAD_TYPES).find(
    ([, uploadExtension]) => uploadExtension === allowedExtension
  );
  return match ? match[0] : null;
};

export const uploadTypeOf = (file) => {
  const type = file?.type;
  if (typeof type === "string" && Object.hasOwn(DOCUMENT_UPLOAD_TYPES, type)) {
    return type;
  }
  return type === "" ? typeForExtension(extensionOf(file.name)) : null;
};

export const validateUploadFile = (file) => {
  if (!file) {
    return "required";
  }
  if (uploadTypeOf(file) === null) {
    return "typeNotAllowed";
  }
  const hasContent = file.size > 0;
  if (!hasContent) {
    return "empty";
  }
  return file.size > MAX_DOCUMENT_BYTES ? "tooLarge" : null;
};

const fileNameError = (file) => {
  const length = characterCount(file.name);
  return length === 0 || length > MAX_FILE_NAME_LENGTH ? "invalidFileName" : null;
};

const fileError = (file) => validateUploadFile(file) ?? fileNameError(file);

const categoryError = (category) => {
  if (!isFilledIn(category)) {
    return "required";
  }
  return DOCUMENT_CATEGORIES.includes(category) ? null : "invalidCategory";
};

const lengthError = (value, maxLength) => (characterCount(value) > maxLength ? "tooLong" : null);

const dateError = (value) => (isFilledIn(value) && timestampOf(value) === null ? "invalidDate" : null);

const expirationDateError = ({ category, issueDate, expirationDate }) => {
  if (!isFilledIn(expirationDate)) {
    return CATEGORIES_REQUIRING_EXPIRATION_DATE.includes(category) ? "required" : null;
  }
  const expiration = timestampOf(expirationDate);
  if (expiration === null) {
    return "invalidDate";
  }
  const issue = timestampOf(issueDate);
  return issue !== null && expiration < issue ? "beforeIssueDate" : null;
};

const FORM_RULES = Object.freeze({
  file: (values) => fileError(values.file),
  category: (values) => categoryError(values.category),
  title: (values) => lengthError(values.title, MAX_TITLE_LENGTH),
  description: (values) => lengthError(values.description, MAX_DESCRIPTION_LENGTH),
  issueDate: (values) => dateError(values.issueDate),
  expirationDate: expirationDateError,
});

export const validateUploadForm = (values) =>
  Object.fromEntries(
    Object.entries(FORM_RULES)
      .map(([field, rule]) => [field, rule(values)])
      .filter(([, errorKey]) => errorKey !== null)
  );

const linksOf = ({ propertyId, ownerId }) => {
  const ownerLink = isFilledIn(ownerId)
    ? { entity_type: OWNER_ENTITY_TYPE, entity_id: ownerId.trim().toLowerCase() }
    : null;
  const propertyLink = isFilledIn(propertyId)
    ? { entity_type: PROPERTY_ENTITY_TYPE, entity_id: propertyId.trim() }
    : null;
  return [propertyLink, ownerLink].filter((link) => link !== null);
};

const optionalFields = (values) => ({
  title: filledInText(values.title),
  description: filledInText(values.description),
  issue_date: timestampOf(values.issueDate),
  expiration_date: timestampOf(values.expirationDate),
});

export const buildCreatePayload = (values, { key, file }) => {
  const links = linksOf(values);
  const filledInFields = Object.entries(optionalFields(values)).filter(([, value]) => value !== null);
  return {
    key,
    file_name: file.name.trim(),
    category: values.category,
    ...Object.fromEntries(filledInFields),
    ...(links.length > 0 ? { links } : {}),
  };
};
