import { LambdaApiError, createLambdaApiRequest, isHttpsUrl } from "../../services/lambdaApiRequest";
import { getDocumentApiUrl } from "./documentApiConfig";

const LIST_ACTION = "list";
const VIEW_URL_ACTION = "view-url";
const UPLOAD_URL_ACTION = "upload-url";
const CREATE_ACTION = "create";
const ARCHIVE_ACTION = "archive";
const UNARCHIVE_ACTION = "unarchive";
const DELETE_ACTION = "delete";
const UNREADABLE_MESSAGE = "The documents service returned an unreadable response.";

export class DocumentApiError extends LambdaApiError {
  constructor(message, details) {
    super(message, details);
    this.name = "DocumentApiError";
  }
}

const request = createLambdaApiRequest({
  getBaseUrl: getDocumentApiUrl,
  ErrorClass: DocumentApiError,
  failedMessage: (status) => `The documents request failed with status ${status}.`,
  unreadableMessage: UNREADABLE_MESSAGE,
});

const isGiven = (value) => value !== undefined && value !== null && value !== "";

const isNonEmptyString = (value) => typeof value === "string" && value !== "";

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const listQuery = (filters) =>
  Object.fromEntries(
    Object.entries({
      action: LIST_ACTION,
      category: filters.category,
      entity_type: filters.entity_type,
      entity_id: filters.entity_id,
      archived: filters.archived === true ? "true" : undefined,
    }).filter(([, value]) => isGiven(value))
  );

export const listDocuments = async (filters = {}) => {
  const payload = await request({ method: "GET", query: listQuery(filters) });
  if (!Array.isArray(payload?.documents)) {
    throw new DocumentApiError(UNREADABLE_MESSAGE, { status: null, serverMessage: null });
  }
  return payload.documents;
};

export const getViewUrl = async (id, disposition) => {
  const payload = await request({ method: "GET", query: { action: VIEW_URL_ACTION, id, disposition } });
  if (typeof payload?.url !== "string" || !isHttpsUrl(payload.url)) {
    throw new DocumentApiError(UNREADABLE_MESSAGE, { status: null, serverMessage: null });
  }
  return payload.url;
};

export const getUploadUrl = async (fileType, fileSize) => {
  const payload = await request({ method: "GET", query: { action: UPLOAD_URL_ACTION, fileType, fileSize } });
  const isReadable =
    typeof payload?.uploadUrl === "string" && isHttpsUrl(payload.uploadUrl) && isNonEmptyString(payload.key);
  if (!isReadable) {
    throw new DocumentApiError(UNREADABLE_MESSAGE, { status: null, serverMessage: null });
  }
  return { uploadUrl: payload.uploadUrl, key: payload.key };
};

export const uploadFile = async (uploadUrl, file, fileType, { signal } = {}) => {
  const response = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": fileType },
    body: file,
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    throw new DocumentApiError(`The file upload failed with status ${response.status}.`, {
      status: response.status,
      serverMessage: null,
    });
  }
};

const readDocument = (payload) => {
  if (!isPlainObject(payload?.document) || !isNonEmptyString(payload.document.id)) {
    throw new DocumentApiError(UNREADABLE_MESSAGE, { status: null, serverMessage: null });
  }
  return payload.document;
};

export const createDocument = async (payload) =>
  readDocument(await request({ method: "POST", query: { action: CREATE_ACTION }, body: payload }));

const changeDocumentState = async (action, id) => {
  const changed = readDocument(await request({ method: "POST", query: { action, id } }));
  if (changed.id !== id) {
    throw new DocumentApiError(UNREADABLE_MESSAGE, { status: null, serverMessage: null });
  }
  return changed;
};

export const archiveDocument = (id) => changeDocumentState(ARCHIVE_ACTION, id);

export const unarchiveDocument = (id) => changeDocumentState(UNARCHIVE_ACTION, id);

export const deleteDocument = (id) => changeDocumentState(DELETE_ACTION, id);
