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

export const getOwner = async (id) => request({ method: "GET", query: { id: requireOwnerId(id) } });

export const createOwner = (body) => request({ method: "POST", body });

export const updateOwner = async (id, changes) =>
  request({ method: "PATCH", query: { id: requireOwnerId(id) }, body: changes });

export const archiveOwner = async (id) =>
  request({ method: "PATCH", query: { action: "archive", id: requireOwnerId(id) } });

export const setShares = async ({ property_id, effective_from, shares }) =>
  request({ method: "PUT", query: { action: "set-shares" }, body: { property_id, effective_from, shares } });
