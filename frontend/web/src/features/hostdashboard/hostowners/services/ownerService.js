import { LambdaApiError, createLambdaApiRequest } from "../../services/lambdaApiRequest";
import { getOwnerApiUrl } from "./ownerApiConfig";

export class OwnerApiError extends LambdaApiError {
  constructor(message, details) {
    super(message, details);
    this.name = "OwnerApiError";
  }
}

const request = createLambdaApiRequest({
  getBaseUrl: getOwnerApiUrl,
  ErrorClass: OwnerApiError,
  failedMessage: (status) => `The property owners request failed with status ${status}.`,
  unreadableMessage: "The property owners service returned an unreadable response.",
});

const requireOwnerId = (id) => {
  if (typeof id !== "string" || id.trim() === "") {
    throw new Error("An owner id is required.");
  }
  return id.trim();
};

export const listOwners = () => request({ method: "GET" });

export const listOwnerStatementDrafts = ({ limit = 100, offset = 0 } = {}) =>
  request({ method: "GET", query: { action: "statements", limit, offset } });

export const getOwnerStatementDraft = async (id) =>
  request({ method: "GET", query: { action: "statement", id: requireOwnerId(id) } });

export const createOwnerStatementDraft = (body) =>
  request({ method: "POST", query: { action: "statement-draft" }, body });

export const getOwner = async (id) => request({ method: "GET", query: { id: requireOwnerId(id) } });

const requireTimestamp = (value, field) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(field + " must be a non-negative integer timestamp.");
  return value;
};

export const getFinancialSourceData = async ({ ownerId, periodStartMs, periodEndMs, limit = 100, offset = 0 }) => {
  const start = requireTimestamp(periodStartMs, "periodStartMs");
  const end = requireTimestamp(periodEndMs, "periodEndMs");
  if (end <= start) throw new Error("periodEndMs must be later than periodStartMs.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new Error("limit must be between 1 and 500.");
  if (!Number.isInteger(offset) || offset < 0 || offset > 1000000) throw new Error("offset must be between 0 and 1000000.");

  return request({
    method: "GET",
    query: {
      action: "financial-data",
      id: requireOwnerId(ownerId),
      period_start_ms: start,
      period_end_ms: end,
      limit,
      offset,
    },
  });
};

export const createOwner = (body) => request({ method: "POST", body });

export const updateOwner = async (id, changes) =>
  request({ method: "PATCH", query: { id: requireOwnerId(id) }, body: changes });

export const archiveOwner = async (id) =>
  request({ method: "PATCH", query: { action: "archive", id: requireOwnerId(id) } });

export const setShares = async ({ property_id, effective_from, shares }) =>
  request({ method: "PUT", query: { action: "set-shares" }, body: { property_id, effective_from, shares } });
