import { LambdaApiError, createLambdaApiRequest, isHttpsUrl } from "../../services/lambdaApiRequest";
import { getDocumentApiUrl } from "./documentApiConfig";

const LIST_ACTION = "list";
const VIEW_URL_ACTION = "view-url";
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

const listQuery = (filters) =>
  Object.fromEntries(
    Object.entries({
      action: LIST_ACTION,
      category: filters.category,
      entity_type: filters.entity_type,
      entity_id: filters.entity_id,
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
