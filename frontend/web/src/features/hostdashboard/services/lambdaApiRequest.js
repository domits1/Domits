import { Auth } from "aws-amplify";

const SIGNED_OUT_MESSAGE = "We could not read your sign-in. Please sign in again.";
const UNAUTHORIZED_STATUS = 401;
const SESSION_NETWORK_ERROR_CODE = "NetworkError";

export class LambdaApiError extends Error {
  constructor(message, { status, serverMessage }) {
    super(message);
    this.name = "LambdaApiError";
    this.status = status;
    this.serverMessage = serverMessage;
  }
}

export const isHttpsUrl = (value) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

export const requireApiUrl = (value, { variableName, apiName }) => {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${variableName} is not set. Add the ${apiName} API URL to the environment.`);
  }
  const url = value.trim();
  if (!isHttpsUrl(url)) {
    throw new Error(`${variableName} must be an absolute https URL.`);
  }
  return url;
};

const buildUrl = (baseUrl, query) => {
  const pairs = Object.entries(query).map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  return pairs.length === 0 ? baseUrl : `${baseUrl}?${pairs.join("&")}`;
};

const readPayload = async (response) => {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
};

const readServerMessage = (payload) =>
  payload !== null && typeof payload === "object" && typeof payload.message === "string" ? payload.message : null;

const readAccessToken = async (signedOutError) => {
  let session;
  try {
    session = await Auth.currentSession();
  } catch (error) {
    throw error?.code === SESSION_NETWORK_ERROR_CODE ? error : signedOutError();
  }
  const token = session?.getAccessToken?.()?.getJwtToken?.();
  if (typeof token !== "string" || token === "") {
    throw signedOutError();
  }
  return token;
};

export const createLambdaApiRequest = ({ getBaseUrl, ErrorClass, failedMessage, unreadableMessage }) => {
  const signedOutError = () => new ErrorClass(SIGNED_OUT_MESSAGE, { status: UNAUTHORIZED_STATUS, serverMessage: null });

  return async ({ method, query = {}, body }) => {
    const url = buildUrl(getBaseUrl(), query);
    const token = await readAccessToken(signedOutError);
    const hasBody = body !== undefined;
    const headers = hasBody ? { Authorization: token, "Content-Type": "application/json" } : { Authorization: token };
    const response = await fetch(url, { method, headers, ...(hasBody ? { body: JSON.stringify(body) } : {}) });
    const payload = await readPayload(response);

    if (!response.ok) {
      const serverMessage = readServerMessage(payload);
      throw new ErrorClass(serverMessage ?? failedMessage(response.status), { status: response.status, serverMessage });
    }
    if (payload === undefined) {
      throw new ErrorClass(unreadableMessage, { status: response.status, serverMessage: null });
    }
    return payload;
  };
};
