import { compactChannexValuesToDateRanges } from "../../utils/channexAriDateRanges.js";

const CHANNEX_BASE_URL = process.env.CHANNEX_BASE_URL || "https://staging.channex.io";

const requireStr = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
const normalizeNonNegativeInteger = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric >= 0 ? Math.trunc(numeric) : null;
};
const normalizeWarnings = (parsed) => (Array.isArray(parsed?.meta?.warnings) ? parsed.meta.warnings : []);
const normalizeTaskIds = (parsed) =>
  Array.isArray(parsed?.data) ? parsed.data.map((item) => requireStr(item?.id)).filter(Boolean) : [];
// Infants are left out: they do not count towards a stay's guest maximum.
const countGuests = (occupancy) =>
  (normalizeNonNegativeInteger(occupancy?.adults) ?? 0) + (normalizeNonNegativeInteger(occupancy?.children) ?? 0);
const resolveGuestCount = (attributes, rooms) => {
  const guestCount = attributes?.occupancy
    ? countGuests(attributes.occupancy)
    : rooms.reduce((total, room) => total + countGuests(room?.occupancy), 0);
  return guestCount > 0 ? guestCount : null;
};
const normalizeChannexBookingRevision = (row) => {
  const revisionId = requireStr(row?.id);
  const attributes = row?.attributes && typeof row.attributes === "object" ? row.attributes : {};
  const customer = attributes?.customer && typeof attributes.customer === "object" ? attributes.customer : {};
  const rooms = Array.isArray(attributes?.rooms) ? attributes.rooms : [];
  const firstRoom = rooms.at(0) ?? null;

  return {
    revisionId,
    bookingId: requireStr(attributes?.booking_id),
    propertyId: requireStr(attributes?.property_id),
    uniqueId: requireStr(attributes?.unique_id),
    systemId: requireStr(attributes?.system_id),
    otaReservationCode: requireStr(attributes?.ota_reservation_code),
    otaName: requireStr(attributes?.ota_name),
    status: requireStr(attributes?.status),
    arrivalDate: requireStr(attributes?.arrival_date),
    departureDate: requireStr(attributes?.departure_date),
    arrivalHour: requireStr(attributes?.arrival_hour),
    amount: attributes?.amount ?? null,
    currency: requireStr(attributes?.currency),
    insertedAt: requireStr(attributes?.inserted_at),
    // Channex sends the first name as customer.name and the last name as customer.surname.
    guestName: [requireStr(customer?.name), requireStr(customer?.surname)].filter(Boolean).join(" ") || null,
    guestCount: resolveGuestCount(attributes, rooms),
    rooms: rooms.map((room) => ({
      roomTypeId: requireStr(room?.room_type_id),
      ratePlanId: requireStr(room?.rate_plan_id),
    })),
    ratePlanId: requireStr(firstRoom?.rate_plan_id),
    roomTypeId: requireStr(firstRoom?.room_type_id),
    rawPayload: row,
  };
};

const parseJsonSafely = (value) => {
  try {
    if (!value) return null;
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const getProviderStatusForHttpStatus = (httpStatus, fallbackStatus) => {
  if (httpStatus === 401) {
    return "UNAUTHORIZED";
  }
  return fallbackStatus;
};

const CHANNEX_MESSAGE_SEND_ERROR_CODES = {
  401: "UNAUTHORIZED",
  403: "MESSAGING_NOT_INSTALLED",
  404: "THREAD_NOT_FOUND",
  422: "OTA_MESSAGING_UNSUPPORTED",
};

const getPushGroupIdentity = (group, includeRatePlanId = false) => {
  const identity = {
    externalPropertyId: requireStr(group?.externalPropertyId),
    externalRoomTypeId: requireStr(group?.externalRoomTypeId),
  };
  if (Array.isArray(group?.externalPropertyIds)) {
    identity.externalPropertyIds = group.externalPropertyIds.map(requireStr).filter(Boolean);
  }
  if (Array.isArray(group?.externalRoomTypeIds)) {
    identity.externalRoomTypeIds = group.externalRoomTypeIds.map(requireStr).filter(Boolean);
  }
  if (includeRatePlanId) {
    identity.externalRatePlanId = requireStr(group?.externalRatePlanId);
    if (Array.isArray(group?.externalRatePlanIds)) {
      identity.externalRatePlanIds = group.externalRatePlanIds.map(requireStr).filter(Boolean);
    }
  }
  return identity;
};

// Every availability and restrictions push goes out here, so the date ranges Channex asks
// for are built in one place for the calendar outbox, the full sync and the older paths.
const buildRequestBody = (group) => ({
  values: compactChannexValuesToDateRanges(Array.isArray(group?.values) ? group.values : []),
});

const getFailedPushProviderStatus = (httpStatus, fallbackStatus) => {
  if (httpStatus === 401) {
    return "UNAUTHORIZED";
  }
  if (httpStatus === 429) {
    return "RATE_LIMITED";
  }
  return fallbackStatus;
};

const buildInvalidCredentialsPushResult = (group, includeRatePlanId) => ({
  ...getPushGroupIdentity(group, includeRatePlanId),
  requestBody: buildRequestBody(group),
  httpStatus: null,
  providerStatus: "INVALID_CREDENTIALS",
  success: false,
  taskId: null,
  warnings: [],
  errorCode: "MISSING_API_KEY",
  errorMessage: "Channex credentials must include apiKey.",
});

const buildMissingValuesPushResult = ({ group, requestBody, includeRatePlanId, errorCode, errorMessage }) => ({
  ...getPushGroupIdentity(group, includeRatePlanId),
  requestBody,
  httpStatus: null,
  providerStatus: "INVALID_REQUEST",
  success: false,
  taskId: null,
  warnings: [],
  errorCode,
  errorMessage,
});

// Channex may say how long to wait after a 429, either in seconds or as an HTTP date.
export const parseRetryAfterMs = (value, now = Date.now()) => {
  if (value === null || value === undefined || value === "") return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - now);
};

const buildProviderPushFailureResult = ({
  group,
  requestBody,
  response,
  parsed,
  warnings,
  taskIds,
  includeRatePlanId,
  fallbackStatus,
  errorCodePrefix,
  errorMessagePrefix,
}) => ({
  ...getPushGroupIdentity(group, includeRatePlanId),
  requestBody,
  httpStatus: response.status,
  providerStatus: getFailedPushProviderStatus(response.status, fallbackStatus),
  retryAfterMs: parseRetryAfterMs(response.headers?.get?.("retry-after")),
  success: false,
  taskId: taskIds[0] ?? null,
  warnings,
  errorCode:
    parsed?.errors?.code ||
    parsed?.error?.code ||
    `${errorCodePrefix}_${response.status}`,
  errorMessage:
    parsed?.errors?.title ||
    parsed?.error?.message ||
    `${errorMessagePrefix} failed with status ${response.status}.`,
});

const buildProviderPushSuccessResult = ({ group, requestBody, response, warnings, taskIds, includeRatePlanId }) => ({
  ...getPushGroupIdentity(group, includeRatePlanId),
  requestBody,
  httpStatus: response.status,
  providerStatus: warnings.length ? "ACCEPTED_WITH_WARNINGS" : "SYNCED",
  success: warnings.length === 0,
  taskId: taskIds[0] ?? null,
  warnings,
  errorCode: null,
  errorMessage: warnings.length ? "Channex accepted the request with warnings." : null,
});

const buildProviderPushExceptionResult = ({
  group,
  requestBody,
  error,
  includeRatePlanId,
  fallbackStatus,
  requestFailedCode,
  requestFailedMessage,
}) => ({
  ...getPushGroupIdentity(group, includeRatePlanId),
  requestBody,
  httpStatus: null,
  providerStatus: fallbackStatus,
  success: false,
  taskId: null,
  warnings: [],
  errorCode: error?.code || error?.name || requestFailedCode,
  errorMessage: error?.message || requestFailedMessage,
});

const withPushRequestContext = (result, endpointPath) => ({
  ...result,
  endpoint: endpointPath,
  method: "POST",
});

// Runs work(signal) and aborts it after requestTimeoutMs; no limit when requestTimeoutMs is not a positive
// number. Returns { timedOut: true } on the timeout and { timedOut: false, value } otherwise. Any other
// error is rethrown, so every caller keeps its own error shape.
const runWithTimeout = async (requestTimeoutMs, work) => {
  const limitMs = Number(requestTimeoutMs);
  const controller = Number.isFinite(limitMs) && limitMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), Math.trunc(limitMs)) : null;
  try {
    return { timedOut: false, value: await work(controller?.signal) };
  } catch (error) {
    if (controller?.signal.aborted) return { timedOut: true };
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const postChannexPushRequest = async ({ apiKey, endpointPath, requestBody, requestTimeoutMs = null, method = "POST" }) => {
  const url = new URL(endpointPath, CHANNEX_BASE_URL);
  const { timedOut, value } = await runWithTimeout(requestTimeoutMs, async (signal) => {
    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "user-api-key": apiKey,
      },
      body: JSON.stringify(requestBody),
      ...(signal ? { signal } : {}),
    });
    const rawText = await response.text();
    const parsed = parseJsonSafely(rawText);
    return {
      response,
      parsed,
      warnings: normalizeWarnings(parsed),
      taskIds: normalizeTaskIds(parsed),
    };
  });
  if (timedOut) {
    const timeoutError = new Error(`Channex push request timed out after ${Math.trunc(Number(requestTimeoutMs))} ms.`);
    timeoutError.code = "CHANNEX_PUSH_REQUEST_TIMEOUT";
    throw timeoutError;
  }
  return value;
};

// Channex lists answer 10 records unless asked for more, and 100 is the most per page.
// Look-before-create (design note D2) needs the whole list: a cut-off list makes it create a duplicate,
// so a page that fails fails the whole list. All hosts share Domits' key (D8), so the property list
// grows with Domits; the page cap keeps a Lambda from paging until its timeout and fails loudly instead.
const LIST_PAGE_LIMIT = 100;
const LIST_MAX_PAGES = 20;
// One deadline for all pages of a list: a turn-on runs three lists and three creates inside
// API Gateway's 29 s, and a per-page timeout could still add up past it over twenty pages.
const LIST_REQUEST_TIMEOUT_MS = 5000;

const fetchPages = async ({ url, apiKey, signal }) => {
  const rows = [];
  for (let page = 1; page <= LIST_MAX_PAGES; page += 1) {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set("pagination[limit]", String(LIST_PAGE_LIMIT));
    pageUrl.searchParams.set("pagination[page]", String(page));

    const response = await fetch(pageUrl, {
      method: "GET",
      headers: { "Content-Type": "application/json", "user-api-key": apiKey },
      signal,
    });
    const parsed = parseJsonSafely(await response.text());
    if (!response.ok) return { httpStatus: response.status, parsed };

    const data = Array.isArray(parsed?.data) ? parsed.data : null;
    if (!data) return { invalidResponse: true };
    rows.push(...data);

    const total = parsed?.meta?.total;
    const lastPage = data.length < LIST_PAGE_LIMIT || (Number.isInteger(total) && rows.length >= total);
    if (lastPage) return { rows };
  }
  return { tooManyPages: true };
};

// Returns { rows }, { httpStatus, parsed } for an error answer, { invalidResponse: true } or { tooManyPages: true }.
// Throws an error with code CHANNEX_LIST_TIMEOUT when the deadline passes.
const readAllPages = async ({ url, apiKey, requestTimeoutMs = LIST_REQUEST_TIMEOUT_MS }) => {
  // Always limited: a missing or zero value falls back to the default instead of meaning "no limit".
  const limitMs = requestTimeoutMs || LIST_REQUEST_TIMEOUT_MS;
  const { timedOut, value } = await runWithTimeout(limitMs, (signal) => fetchPages({ url, apiKey, signal }));
  if (!timedOut) return value;
  const timeoutError = new Error(`Channex list request timed out after ${limitMs} ms.`);
  timeoutError.code = "CHANNEX_LIST_TIMEOUT";
  throw timeoutError;
};

// A 4xx is a known refusal: nothing was created (design note D2).
// A timeout, a 5xx, a network error or a success without an id may still have created it in Channex,
// so those report outcomeUnknown and the caller must look before it creates again.
const CREATE_REQUEST_TIMEOUT_MS = 8000;
// The booking feed, fetching one revision and acknowledging it: the poll makes these calls listing
// after listing, so one that never answers must not hold up the whole run.
const BOOKING_REQUEST_TIMEOUT_MS = 8000;

const createChannexObject = async ({ credentials, endpointPath, requestBody, requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS }) => {
  const apiKey = requireStr(credentials?.apiKey);
  if (!apiKey) {
    return { success: false, outcomeUnknown: false, errorCode: "MISSING_API_KEY", errorMessage: "Channex credentials must include apiKey." };
  }

  let response;
  let parsed;
  try {
    ({ response, parsed } = await postChannexPushRequest({ apiKey, endpointPath, requestBody, requestTimeoutMs }));
  } catch (error) {
    const timedOut = error?.code === "CHANNEX_PUSH_REQUEST_TIMEOUT";
    return {
      success: false,
      outcomeUnknown: true,
      errorCode: timedOut ? "CHANNEX_CREATE_TIMEOUT" : error?.code || "CHANNEX_CREATE_REQUEST_FAILED",
      errorMessage: error?.message || "Channex create request failed.",
    };
  }

  if (!response.ok) {
    return {
      success: false,
      outcomeUnknown: response.status >= 500,
      retryable: response.status === 429,
      httpStatus: response.status,
      errorCode: parsed?.errors?.code || `CHANNEX_CREATE_${response.status}`,
      errorMessage: parsed?.errors?.title || `Channex create failed with status ${response.status}.`,
      validationDetails: parsed?.errors?.details ?? null,
    };
  }

  const externalId = requireStr(parsed?.data?.id);
  if (!externalId) {
    return { success: false, outcomeUnknown: true, errorCode: "CHANNEX_CREATE_INVALID_RESPONSE", errorMessage: "Channex create response had no id." };
  }
  return { success: true, externalId, outcomeUnknown: false };
};

// Which Domits platform a Channex channel belongs to (design note D6, #4322).
// Channex names a platform in two ways: a long name in its API and a short code in its connect screen,
// so both are listed. A name that is not here is skipped and logged as CHANNEX_UNKNOWN_CHANNEL_CODE.
const OTA_CODE_BY_CHANNEX_CODE = Object.freeze({
  // Booking.com
  BookingCom: "BookingCom",
  BDC: "BookingCom",
  // Airbnb
  AirBNB: "Airbnb",
  ABB: "Airbnb",
  // Vrbo: Channex staging has no Vrbo to check, so every likely name is accepted
  VRBO: "Vrbo",
  Vrbo: "Vrbo",
  HomeAway: "Vrbo",
  VRB: "Vrbo",
  // Expedia
  Expedia: "Expedia",
  EXP: "Expedia",
  // Agoda
  Agoda: "Agoda",
  AGO: "Agoda",
  // Trip.com: Channex calls it CTrip
  CTrip: "TripCom",
  Ctrip: "TripCom",
  CTP: "TripCom",
  // Hopper Homes (not "Hopper": that is Hopper's hotel channel, which Domits does not offer)
  HopperHomes: "HopperHomes",
  HPH: "HopperHomes",
});

const getChannexWithTimeout = async ({ apiKey, url, requestTimeoutMs }) => {
  // Always limited: a missing or zero value falls back to the default instead of meaning "no limit".
  const { timedOut, value } = await runWithTimeout(requestTimeoutMs || CREATE_REQUEST_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url, {
      method: "GET",
      headers: { "Content-Type": "application/json", "user-api-key": apiKey },
      signal,
    });
    return { response, parsed: parseJsonSafely(await response.text()) };
  });
  return timedOut ? { response: null, parsed: null, timedOut: true } : { ...value, timedOut: false };
};

// Channel calls of the disconnect worker (D5): only what can pass on a later try is retryable.
const isRetryableStatus = (status) => status === 429 || status >= 500;

const channelCallFailure = (response, parsed, codePrefix, label = "call") => ({
  success: false,
  retryable: isRetryableStatus(response.status),
  errorCode: parsed?.errors?.code || `${codePrefix}_${response.status}`,
  errorMessage: parsed?.errors?.title || `Channex ${label} failed with status ${response.status}.`,
});

// No answer at all (timeout or network): Channex may not have seen the call, so it can be tried again.
const channelRequestFailure = (error, codePrefix, label) => ({
  success: false,
  retryable: true,
  errorCode: error?.code === "CHANNEX_PUSH_REQUEST_TIMEOUT" ? `${codePrefix}_TIMEOUT` : `${codePrefix}_REQUEST_FAILED`,
  errorMessage: error?.message || `Channex ${label} request failed.`,
});

const toRatePlanMapping = (row) => ({
  id: requireStr(row?.id),
  ratePlanId: requireStr(row?.rate_plan_id),
  settings: row?.settings ?? null,
});

const pushGroupedPayloads = async ({
  apiKey,
  groups,
  endpointPath,
  includeRatePlanId = false,
  missingValuesCode,
  missingValuesMessage,
  fallbackStatus,
  errorCodePrefix,
  errorMessagePrefix,
  requestFailedCode,
  requestFailedMessage,
  requestTimeoutMs = null,
  stopOnFailure = false,
}) => {
  if (!apiKey) {
    return {
      success: false,
      results: groups.map((group) =>
        withPushRequestContext(buildInvalidCredentialsPushResult(group, includeRatePlanId), endpointPath)
      ),
    };
  }

  const results = [];
  for (const group of groups) {
    const requestBody = buildRequestBody(group);
    if (requestBody.values.length === 0) {
      results.push(
        withPushRequestContext(
          buildMissingValuesPushResult({
            group,
            requestBody,
            includeRatePlanId,
            errorCode: missingValuesCode,
            errorMessage: missingValuesMessage,
          }),
          endpointPath
        )
      );
      continue;
    }

    try {
      const providerResponse = await postChannexPushRequest({ apiKey, endpointPath, requestBody, requestTimeoutMs });
      if (providerResponse.response.ok) {
        results.push(
          withPushRequestContext(
            buildProviderPushSuccessResult({
              group,
              requestBody,
              response: providerResponse.response,
              warnings: providerResponse.warnings,
              taskIds: providerResponse.taskIds,
              includeRatePlanId,
            }),
            endpointPath
          )
        );
        continue;
      }

      results.push(
        withPushRequestContext(
          buildProviderPushFailureResult({
            group,
            requestBody,
            response: providerResponse.response,
            parsed: providerResponse.parsed,
            warnings: providerResponse.warnings,
            taskIds: providerResponse.taskIds,
            includeRatePlanId,
            fallbackStatus,
            errorCodePrefix,
            errorMessagePrefix,
          }),
          endpointPath
        )
      );
      if (stopOnFailure) break;
    } catch (error) {
      results.push(
        withPushRequestContext(
          buildProviderPushExceptionResult({
            group,
            requestBody,
            error,
            includeRatePlanId,
            fallbackStatus,
            requestFailedCode,
            requestFailedMessage,
          }),
          endpointPath
        )
      );
      if (stopOnFailure) break;
    }
  }

  return {
    // [].every(...) is vacuously true, so an empty batch must be checked for explicitly:
    // otherwise pushing nothing would report the same success as pushing everything.
    success: results.length > 0 && results.every((result) => result.success),
    results,
  };
};

export default class ChannexProviderClient {
  async listReviews(credentials, { propertyId, page, limit, direction }) {
    return this.#readReviews(credentials, "/api/v1/reviews", {
      "filter[property_id]": propertyId,
      "pagination[page]": page,
      "pagination[limit]": limit,
      "order[received_at]": direction,
    });
  }

  async getReview(credentials, reviewId) {
    return this.#readReviews(credentials, `/api/v1/reviews/${encodeURIComponent(reviewId)}`);
  }

  async #readReviews(credentials, path, query = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey || !/^[\x21-\x7e]+$/.test(apiKey)) return { failure: "configuration" };

    let url;
    try {
      url = new URL(path, CHANNEX_BASE_URL);
      if (url.protocol !== "https:" || url.username || url.password) return { failure: "configuration" };
    } catch {
      return { failure: "configuration" };
    }
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);

    try {
      const { timedOut, value } = await runWithTimeout(LIST_REQUEST_TIMEOUT_MS, async (signal) => {
        const response = await fetch(url, {
          method: "GET",
          headers: { "Content-Type": "application/json", "user-api-key": apiKey },
          redirect: "error",
          signal,
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          return {
            status: response.status,
            retryAfterMs: parseRetryAfterMs(response.headers?.get?.("retry-after")),
          };
        }
        return { body: parseJsonSafely(await response.text()) };
      });
      return timedOut ? { failure: "timeout" } : value;
    } catch {
      return { failure: "network" };
    }
  }


  async validateApiKey(credentials) {
    const apiKey = requireStr(credentials?.apiKey);

    if (!apiKey) {
      return {
        success: false,
        canValidate: true,
        externalAccountId: null,
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    try {
      const url = new URL("/api/v1/properties", CHANNEX_BASE_URL);
      const response = await fetch(url, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "user-api-key": apiKey,
        },
      });

      const rawText = await response.text();
      const parsed = parseJsonSafely(rawText);

      if (!response.ok) {
        return {
          success: false,
          canValidate: true,
          externalAccountId: null,
          providerStatus: getProviderStatusForHttpStatus(response.status, "VALIDATION_FAILED"),
          errorCode:
            parsed?.errors?.code ||
            parsed?.error?.code ||
            `CHANNEX_VALIDATE_${response.status}`,
          errorMessage:
            parsed?.errors?.title ||
            parsed?.error?.message ||
            `Channex validation failed with status ${response.status}.`,
        };
      }

      const firstPropertyId = requireStr(parsed?.data?.[0]?.id);

      return {
        success: true,
        canValidate: true,
        externalAccountId: firstPropertyId,
        providerStatus: "ACTIVE",
        errorCode: null,
        errorMessage: null,
      };
    } catch (error) {
      return {
        success: false,
        canValidate: true,
        externalAccountId: null,
        providerStatus: "VALIDATION_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_VALIDATION_REQUEST_FAILED",
        errorMessage: error?.message || "Channex validation request failed.",
      };
    }
  }

  async listProperties(credentials, { requestTimeoutMs } = {}) {
    const apiKey = requireStr(credentials?.apiKey);

    if (!apiKey) {
      return {
        success: false,
        properties: [],
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    try {
      const url = new URL("/api/v1/properties", CHANNEX_BASE_URL);
      const { rows, httpStatus, parsed, tooManyPages } = await readAllPages({ url, apiKey, requestTimeoutMs });

      if (httpStatus) {
        return {
          success: false,
          properties: [],
          providerStatus: getProviderStatusForHttpStatus(httpStatus, "PROPERTY_LIST_FAILED"),
          errorCode:
            parsed?.errors?.code ||
            parsed?.error?.code ||
            `CHANNEX_PROPERTIES_${httpStatus}`,
          errorMessage:
            parsed?.errors?.title ||
            parsed?.error?.message ||
            `Channex property list failed with status ${httpStatus}.`,
        };
      }

      if (tooManyPages) {
        return {
          success: false,
          properties: [],
          providerStatus: "PROPERTY_LIST_FAILED",
          errorCode: "CHANNEX_PROPERTIES_TOO_MANY_PAGES",
          errorMessage: `Channex property list has more than ${LIST_MAX_PAGES} pages.`,
        };
      }

      if (!rows) {
        return {
          success: false,
          properties: [],
          providerStatus: "INVALID_RESPONSE",
          errorCode: "CHANNEX_PROPERTIES_INVALID_RESPONSE",
          errorMessage: "Channex property list response was missing a usable data array.",
        };
      }

      const properties = rows
        .map((row) => {
          const externalPropertyId = requireStr(row?.id);
          if (!externalPropertyId) return null;

          return {
            externalPropertyId,
            externalPropertyName:
              requireStr(row?.attributes?.title) ||
              requireStr(row?.attributes?.name) ||
              null,
            propertyStatus: requireStr(row?.attributes?.state) || null,
            website: requireStr(row?.attributes?.website) || null,
          };
        })
        .filter(Boolean);

      return {
        success: true,
        properties,
        providerStatus: "ACTIVE",
        errorCode: null,
        errorMessage: null,
      };
    } catch (error) {
      return {
        success: false,
        properties: [],
        providerStatus: "PROPERTY_LIST_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_PROPERTY_LIST_REQUEST_FAILED",
        errorMessage: error?.message || "Channex property list request failed.",
      };
    }
  }

  async listRoomTypes(credentials, externalPropertyId, { requestTimeoutMs } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    const propertyId = requireStr(externalPropertyId);

    if (!apiKey) {
      return {
        success: false,
        roomTypes: [],
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    if (!propertyId) {
      return {
        success: false,
        roomTypes: [],
        providerStatus: "INVALID_REQUEST",
        errorCode: "MISSING_PROPERTY_ID",
        errorMessage: "Channex room type discovery requires externalPropertyId.",
      };
    }

    try {
      const url = new URL("/api/v1/room_types", CHANNEX_BASE_URL);
      url.searchParams.set("filter[property_id]", propertyId);
      const { rows, httpStatus, parsed, tooManyPages } = await readAllPages({ url, apiKey, requestTimeoutMs });

      if (httpStatus) {
        return {
          success: false,
          roomTypes: [],
          providerStatus: getProviderStatusForHttpStatus(httpStatus, "ROOM_TYPE_LIST_FAILED"),
          errorCode:
            parsed?.errors?.code ||
            parsed?.error?.code ||
            `CHANNEX_ROOM_TYPES_${httpStatus}`,
          errorMessage:
            parsed?.errors?.title ||
            parsed?.error?.message ||
            `Channex room type list failed with status ${httpStatus}.`,
        };
      }

      if (tooManyPages) {
        return {
          success: false,
          roomTypes: [],
          providerStatus: "ROOM_TYPE_LIST_FAILED",
          errorCode: "CHANNEX_ROOM_TYPES_TOO_MANY_PAGES",
          errorMessage: `Channex room type list has more than ${LIST_MAX_PAGES} pages.`,
        };
      }

      if (!rows) {
        return {
          success: false,
          roomTypes: [],
          providerStatus: "INVALID_RESPONSE",
          errorCode: "CHANNEX_ROOM_TYPES_INVALID_RESPONSE",
          errorMessage: "Channex room type list response was missing a usable data array.",
        };
      }

      const roomTypes = rows
        .map((row) => {
          const externalRoomTypeId = requireStr(row?.id);
          if (!externalRoomTypeId) return null;
          const attributes = row?.attributes || {};

          return {
            externalRoomTypeId,
            externalRoomTypeName:
              requireStr(attributes?.title) ||
              requireStr(attributes?.name) ||
              null,
            roomTypeStatus: requireStr(attributes?.state) || null,
            countOfRooms: normalizeNonNegativeInteger(
              attributes?.count_of_rooms ??
              attributes?.countOfRooms ??
              attributes?.count
            ),
          };
        })
        .filter(Boolean);

      return {
        success: true,
        roomTypes,
        providerStatus: "ACTIVE",
        errorCode: null,
        errorMessage: null,
      };
    } catch (error) {
      return {
        success: false,
        roomTypes: [],
        providerStatus: "ROOM_TYPE_LIST_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_ROOM_TYPE_LIST_REQUEST_FAILED",
        errorMessage: error?.message || "Channex room type list request failed.",
      };
    }
  }

  async listRatePlans(credentials, externalRoomTypeId, { requestTimeoutMs } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    const roomTypeId = requireStr(externalRoomTypeId);

    if (!apiKey) {
      return {
        success: false,
        ratePlans: [],
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    if (!roomTypeId) {
      return {
        success: false,
        ratePlans: [],
        providerStatus: "INVALID_REQUEST",
        errorCode: "MISSING_ROOM_TYPE_ID",
        errorMessage: "Channex rate plan discovery requires externalRoomTypeId.",
      };
    }

    try {
      const url = new URL("/api/v1/rate_plans", CHANNEX_BASE_URL);
      url.searchParams.set("filter[room_type_id]", roomTypeId);
      const { rows, httpStatus, parsed, tooManyPages } = await readAllPages({ url, apiKey, requestTimeoutMs });

      if (httpStatus) {
        return {
          success: false,
          ratePlans: [],
          providerStatus: getProviderStatusForHttpStatus(httpStatus, "RATE_PLAN_LIST_FAILED"),
          errorCode:
            parsed?.errors?.code ||
            parsed?.error?.code ||
            `CHANNEX_RATE_PLANS_${httpStatus}`,
          errorMessage:
            parsed?.errors?.title ||
            parsed?.error?.message ||
            `Channex rate plan list failed with status ${httpStatus}.`,
        };
      }

      if (tooManyPages) {
        return {
          success: false,
          ratePlans: [],
          providerStatus: "RATE_PLAN_LIST_FAILED",
          errorCode: "CHANNEX_RATE_PLANS_TOO_MANY_PAGES",
          errorMessage: `Channex rate plan list has more than ${LIST_MAX_PAGES} pages.`,
        };
      }

      if (!rows) {
        return {
          success: false,
          ratePlans: [],
          providerStatus: "INVALID_RESPONSE",
          errorCode: "CHANNEX_RATE_PLANS_INVALID_RESPONSE",
          errorMessage: "Channex rate plan list response was missing a usable data array.",
        };
      }

      const ratePlans = rows
        .map((row) => {
          const externalRatePlanId = requireStr(row?.id);
          if (!externalRatePlanId) return null;

          return {
            externalRatePlanId,
            externalRatePlanName:
              requireStr(row?.attributes?.title) ||
              requireStr(row?.attributes?.name) ||
              null,
            ratePlanStatus: requireStr(row?.attributes?.state) || null,
          };
        })
        .filter(Boolean);

      return {
        success: true,
        ratePlans,
        providerStatus: "ACTIVE",
        errorCode: null,
        errorMessage: null,
      };
    } catch (error) {
      return {
        success: false,
        ratePlans: [],
        providerStatus: "RATE_PLAN_LIST_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_RATE_PLAN_LIST_REQUEST_FAILED",
        errorMessage: error?.message || "Channex rate plan list request failed.",
      };
    }
  }

  async createProperty(credentials, body, { requestTimeoutMs } = {}) {
    return createChannexObject({ credentials, endpointPath: "/api/v1/properties", requestBody: body, requestTimeoutMs });
  }

  async createRoomType(credentials, body, { requestTimeoutMs } = {}) {
    return createChannexObject({ credentials, endpointPath: "/api/v1/room_types", requestBody: body, requestTimeoutMs });
  }

  async createRatePlan(credentials, body, { requestTimeoutMs } = {}) {
    return createChannexObject({ credentials, endpointPath: "/api/v1/rate_plans", requestBody: body, requestTimeoutMs });
  }

  // A single-use token (15 minutes) that opens Channex's channel screen for exactly one property
  // (design note D1). Always requested by the backend for the host's own property, never for a browser id.
  async createOneTimeToken(credentials, { propertyId, username } = {}, { requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey) return { success: false, errorCode: "MISSING_API_KEY", errorMessage: "Channex credentials must include apiKey." };
    const property = requireStr(propertyId);
    if (!property) return { success: false, errorCode: "MISSING_PROPERTY_ID", errorMessage: "A Channex property id is required." };

    try {
      const { response, parsed } = await postChannexPushRequest({
        apiKey,
        endpointPath: "/api/v1/auth/one_time_token",
        requestBody: { one_time_token: { property_id: property, username: requireStr(username) } },
        requestTimeoutMs,
      });
      if (!response.ok) {
        return {
          success: false,
          errorCode: parsed?.errors?.code || `CHANNEX_ONE_TIME_TOKEN_${response.status}`,
          errorMessage: parsed?.errors?.title || `Channex one-time token failed with status ${response.status}.`,
        };
      }
      const token = requireStr(parsed?.data?.token);
      if (!token) {
        return { success: false, errorCode: "CHANNEX_ONE_TIME_TOKEN_INVALID_RESPONSE", errorMessage: "Channex returned no token." };
      }
      return { success: true, token };
    } catch (error) {
      const timedOut = error?.code === "CHANNEX_PUSH_REQUEST_TIMEOUT";
      return {
        success: false,
        errorCode: timedOut ? "CHANNEX_ONE_TIME_TOKEN_TIMEOUT" : error?.code || "CHANNEX_ONE_TIME_TOKEN_REQUEST_FAILED",
        errorMessage: error?.message || "Channex one-time token request failed.",
      };
    }
  }

  async listChannels(credentials, propertyId, { requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey) return { success: false, channels: [], errorCode: "MISSING_API_KEY" };
    const property = requireStr(propertyId);
    if (!property) return { success: false, channels: [], errorCode: "MISSING_PROPERTY_ID" };

    const url = new URL("/api/v1/channels", CHANNEX_BASE_URL);
    url.searchParams.set("filter[property_id]", property);
    try {
      const { response, parsed, timedOut } = await getChannexWithTimeout({ apiKey, url, requestTimeoutMs });
      if (timedOut) return { success: false, channels: [], errorCode: "CHANNEX_CHANNELS_TIMEOUT" };
      if (!response.ok) return { success: false, channels: [], errorCode: `CHANNEX_CHANNELS_${response.status}` };
      if (!Array.isArray(parsed?.data)) {
        return { success: false, channels: [], errorCode: "CHANNEX_CHANNELS_INVALID_RESPONSE" };
      }
      const channels = parsed.data
        .map((row) => ({
          channexChannelId: requireStr(row?.id),
          channelCode: row?.attributes?.channel,
          otaCode: OTA_CODE_BY_CHANNEX_CODE[row?.attributes?.channel] ?? null,
          isActive: typeof row?.attributes?.is_active === "boolean" ? row.attributes.is_active : null,
        }))
        .filter((row) => {
          if (row.channexChannelId && !row.otaCode) {
            const event = "CHANNEX_UNKNOWN_CHANNEL_CODE";
            console.warn(JSON.stringify({ event, channexChannelId: row.channexChannelId, channelCode: row.channelCode }));
          }
          return row.channexChannelId && row.otaCode;
        })
        .map(({ channexChannelId, otaCode, isActive }) => ({ channexChannelId, otaCode, isActive }));
      return { success: true, channels };
    } catch (error) {
      return { success: false, channels: [], errorCode: error?.code || "CHANNEX_CHANNELS_REQUEST_FAILED" };
    }
  }

  // Design note D5: the worker reads which properties and mappings a channel carries before taking one
  // listing off it.
  async getChannel(credentials, channexChannelId, { requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey) return { success: false, retryable: false, errorCode: "MISSING_API_KEY" };
    const channelId = requireStr(channexChannelId);
    if (!channelId) return { success: false, retryable: false, errorCode: "MISSING_CHANNEL_ID" };

    const url = new URL(`/api/v1/channels/${encodeURIComponent(channelId)}`, CHANNEX_BASE_URL);
    try {
      const { response, parsed, timedOut } = await getChannexWithTimeout({ apiKey, url, requestTimeoutMs });
      if (timedOut) return { success: false, retryable: true, errorCode: "CHANNEX_CHANNEL_TIMEOUT" };
      if (!response.ok) {
        const retryable = isRetryableStatus(response.status);
        return { success: false, retryable, errorCode: `CHANNEX_CHANNEL_${response.status}` };
      }
      const attributes = parsed?.data?.attributes;
      if (!attributes) return { success: false, retryable: false, errorCode: "CHANNEX_CHANNEL_INVALID_RESPONSE" };
      return {
        success: true,
        channel: {
          channexChannelId: requireStr(parsed.data.id),
          channelCode: requireStr(attributes.channel),
          isActive: typeof attributes.is_active === "boolean" ? attributes.is_active : null,
          propertyIds: (Array.isArray(attributes.properties) ? attributes.properties : [])
            .map(requireStr)
            .filter(Boolean),
          ratePlanMappings: Array.isArray(attributes.rate_plans) ? attributes.rate_plans.map(toRatePlanMapping) : [],
          actions: (Array.isArray(attributes.actions) ? attributes.actions : []).map(requireStr).filter(Boolean),
        },
      };
    } catch {
      return { success: false, retryable: true, errorCode: "CHANNEX_CHANNEL_REQUEST_FAILED" };
    }
  }

  // Design note D5: takes one listing off a channel. Channex replaces the mapping set as a whole and removes a
  // mapping sent with settings null; a part left out of the body is kept as it is.
  async updateChannel(
    credentials,
    channexChannelId,
    { channelCode, propertyIds, ratePlanMappings } = {},
    { requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS } = {}
  ) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey) return { success: false, retryable: false, errorCode: "MISSING_API_KEY" };
    const channelId = requireStr(channexChannelId);
    if (!channelId) return { success: false, retryable: false, errorCode: "MISSING_CHANNEL_ID" };
    const code = requireStr(channelCode);
    if (!code) return { success: false, retryable: false, errorCode: "MISSING_CHANNEL_CODE" };

    const channel = { channel: code };
    if (propertyIds) channel.properties = propertyIds;
    if (ratePlanMappings) {
      channel.rate_plans = ratePlanMappings.map(({ id, ratePlanId, settings }) => ({
        id,
        rate_plan_id: ratePlanId,
        settings,
      }));
    }
    try {
      const { response, parsed } = await postChannexPushRequest({
        apiKey,
        method: "PUT",
        endpointPath: `/api/v1/channels/${encodeURIComponent(channelId)}`,
        requestBody: { channel },
        requestTimeoutMs,
      });
      return response.ok ? { success: true } : channelCallFailure(response, parsed, "CHANNEX_CHANNEL_UPDATE");
    } catch (error) {
      return channelRequestFailure(error, "CHANNEX_CHANNEL_UPDATE", "channel update");
    }
  }

  // Design note D5: switches an OTA off. Deactivating an inactive channel succeeds without changes (Channex
  // docs), so a retry after a timeout is safe. A 4xx other than 429 fails the same way every time.
  async deactivateChannel(credentials, channexChannelId, { requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey) return { success: false, retryable: false, errorCode: "MISSING_API_KEY" };
    const channelId = requireStr(channexChannelId);
    if (!channelId) return { success: false, retryable: false, errorCode: "MISSING_CHANNEL_ID" };

    try {
      const { response, parsed } = await postChannexPushRequest({
        apiKey,
        endpointPath: `/api/v1/channels/${encodeURIComponent(channelId)}/deactivate`,
        requestTimeoutMs,
      });
      return response.ok ? { success: true } : channelCallFailure(response, parsed, "CHANNEX_DEACTIVATE", "deactivate");
    } catch (error) {
      return channelRequestFailure(error, "CHANNEX_DEACTIVATE", "deactivate");
    }
  }

  // #3582: bookings made on the OTA before the channel was connected are not in the booking feed. This action
  // pulls them into Channex without changing availability, and they reach Domits like new bookings. Airbnb
  // takes one listing per call; without a listing id the whole channel is loaded.
  async loadFutureReservations(
    credentials,
    channexChannelId,
    { listingId = null, requestTimeoutMs = CREATE_REQUEST_TIMEOUT_MS } = {}
  ) {
    const apiKey = requireStr(credentials?.apiKey);
    if (!apiKey) return { success: false, retryable: false, errorCode: "MISSING_API_KEY" };
    const channelId = requireStr(channexChannelId);
    if (!channelId) return { success: false, retryable: false, errorCode: "MISSING_CHANNEL_ID" };

    const listing = requireStr(listingId);
    try {
      const { response, parsed } = await postChannexPushRequest({
        apiKey,
        endpointPath: `/api/v1/channels/${encodeURIComponent(channelId)}/execute/load_future_reservations`,
        requestBody: listing ? { listing_id: listing } : undefined,
        requestTimeoutMs,
      });
      return response.ok ? { success: true } : channelCallFailure(response, parsed, "CHANNEX_LOAD_RESERVATIONS");
    } catch (error) {
      return channelRequestFailure(error, "CHANNEX_LOAD_RESERVATIONS", "load future reservations");
    }
  }

  async pushAvailability(credentials, groupedAvailabilityPayloads, options = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    const groups = Array.isArray(groupedAvailabilityPayloads) ? groupedAvailabilityPayloads : [];

    return await pushGroupedPayloads({
      apiKey,
      groups,
      endpointPath: "/api/v1/availability",
      missingValuesCode: "CHANNEX_AVAILABILITY_VALUES_MISSING",
      missingValuesMessage: "Channex availability push requires at least one values entry.",
      fallbackStatus: "AVAILABILITY_PUSH_FAILED",
      errorCodePrefix: "CHANNEX_AVAILABILITY_PUSH",
      errorMessagePrefix: "Channex availability push",
      requestFailedCode: "CHANNEX_AVAILABILITY_PUSH_REQUEST_FAILED",
      requestFailedMessage: "Channex availability push request failed.",
      requestTimeoutMs: options?.requestTimeoutMs,
      stopOnFailure: !!options?.stopOnFailure,
    });
  }

  async pushRestrictions(credentials, groupedRestrictionRatePayloads, options = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    const groups = Array.isArray(groupedRestrictionRatePayloads) ? groupedRestrictionRatePayloads : [];

    return await pushGroupedPayloads({
      apiKey,
      groups,
      endpointPath: "/api/v1/restrictions",
      includeRatePlanId: true,
      requestTimeoutMs: options?.requestTimeoutMs,
      stopOnFailure: !!options?.stopOnFailure,
      missingValuesCode: "CHANNEX_RESTRICTIONS_VALUES_MISSING",
      missingValuesMessage: "Channex restrictions push requires at least one values entry.",
      fallbackStatus: "RESTRICTIONS_PUSH_FAILED",
      errorCodePrefix: "CHANNEX_RESTRICTIONS_PUSH",
      errorMessagePrefix: "Channex restrictions push",
      requestFailedCode: "CHANNEX_RESTRICTIONS_PUSH_REQUEST_FAILED",
      requestFailedMessage: "Channex restrictions push request failed.",
    });
  }

  async listBookingRevisionFeed(
    credentials,
    { externalPropertyId, page = null, requestTimeoutMs = BOOKING_REQUEST_TIMEOUT_MS } = {}
  ) {
    const apiKey = requireStr(credentials?.apiKey);
    const propertyId = requireStr(externalPropertyId);

    if (!apiKey) {
      return {
        success: false,
        revisions: [],
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    if (!propertyId) {
      return {
        success: false,
        revisions: [],
        providerStatus: "INVALID_REQUEST",
        errorCode: "MISSING_PROPERTY_ID",
        errorMessage: "Channex booking revision feed requires externalPropertyId.",
      };
    }

    try {
      const { timedOut, value } = await runWithTimeout(requestTimeoutMs, async (signal) => {
        const url = new URL("/api/v1/booking_revisions/feed", CHANNEX_BASE_URL);
        url.searchParams.set("filter[property_id]", propertyId);
        url.searchParams.set("order[inserted_at]", "asc");
        // Channex returns 10 items per page unless asked for more; 100 is its maximum.
        url.searchParams.set("pagination[limit]", "100");
        if (page !== null) {
          url.searchParams.set("pagination[page]", String(page));
        }

        const response = await fetch(url, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "user-api-key": apiKey,
          },
          signal,
        });

        const rawText = await response.text();
        const parsed = parseJsonSafely(rawText);

        if (!response.ok) {
          return {
            success: false,
            revisions: [],
            httpStatus: response.status,
            providerStatus: response.status === 401 ? "UNAUTHORIZED" : "BOOKING_FEED_FAILED",
            errorCode:
              parsed?.errors?.code ||
              parsed?.error?.code ||
              `CHANNEX_BOOKING_FEED_${response.status}`,
            errorMessage:
              parsed?.errors?.title ||
              parsed?.error?.message ||
              `Channex booking revision feed failed with status ${response.status}.`,
          };
        }

        const rows = Array.isArray(parsed?.data) ? parsed.data : [];
        return {
          success: true,
          revisions: rows.map((row) => normalizeChannexBookingRevision(row)).filter((row) => row.revisionId),
          meta: parsed?.meta ?? null,
          providerStatus: "ACTIVE",
          errorCode: null,
          errorMessage: null,
        };
      });
      if (timedOut) {
        return {
          success: false,
          revisions: [],
          httpStatus: null,
          timedOut: true,
          providerStatus: "BOOKING_FEED_FAILED",
          errorCode: "CHANNEX_BOOKING_FEED_TIMEOUT",
          errorMessage: `Channex booking revision feed request timed out after ${requestTimeoutMs} ms.`,
        };
      }
      return value;
    } catch (error) {
      return {
        success: false,
        revisions: [],
        httpStatus: null,
        providerStatus: "BOOKING_FEED_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_BOOKING_FEED_REQUEST_FAILED",
        errorMessage: error?.message || "Channex booking revision feed request failed.",
      };
    }
  }

  async getBookingRevision(credentials, revisionId, { requestTimeoutMs = BOOKING_REQUEST_TIMEOUT_MS } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    const normalizedRevisionId = requireStr(revisionId);

    if (!apiKey) {
      return {
        success: false,
        revision: null,
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    if (!normalizedRevisionId) {
      return {
        success: false,
        revision: null,
        providerStatus: "INVALID_REQUEST",
        errorCode: "MISSING_BOOKING_REVISION_ID",
        errorMessage: "Channex booking revision fetch requires revisionId.",
      };
    }

    try {
      const { timedOut, value } = await runWithTimeout(requestTimeoutMs, async (signal) => {
        const url = new URL(`/api/v1/booking_revisions/${normalizedRevisionId}`, CHANNEX_BASE_URL);
        const response = await fetch(url, {
          method: "GET",
          headers: {
            "Content-Type": "application/json",
            "user-api-key": apiKey,
          },
          signal,
        });

        const rawText = await response.text();
        const parsed = parseJsonSafely(rawText);

        if (!response.ok) {
          return {
            success: false,
            revision: null,
            providerStatus: response.status === 401 ? "UNAUTHORIZED" : "BOOKING_REVISION_GET_FAILED",
            errorCode:
              parsed?.errors?.code ||
              parsed?.error?.code ||
              `CHANNEX_BOOKING_REVISION_${response.status}`,
            errorMessage:
              parsed?.errors?.title ||
              parsed?.error?.message ||
              `Channex booking revision fetch failed with status ${response.status}.`,
          };
        }

        const row = parsed?.data && typeof parsed.data === "object" ? parsed.data : null;
        const revision = row ? normalizeChannexBookingRevision(row) : null;
        if (!revision?.revisionId) {
          return {
            success: false,
            revision: null,
            providerStatus: "INVALID_RESPONSE",
            errorCode: "CHANNEX_BOOKING_REVISION_INVALID_RESPONSE",
            errorMessage: "Channex booking revision response was missing a usable booking revision object.",
          };
        }

        return {
          success: true,
          revision,
          providerStatus: "ACTIVE",
          errorCode: null,
          errorMessage: null,
        };
      });
      if (timedOut) {
        return {
          success: false,
          revision: null,
          timedOut: true,
          providerStatus: "BOOKING_REVISION_GET_FAILED",
          errorCode: "CHANNEX_BOOKING_REVISION_TIMEOUT",
          errorMessage: `Channex booking revision request timed out after ${requestTimeoutMs} ms.`,
        };
      }
      return value;
    } catch (error) {
      return {
        success: false,
        revision: null,
        providerStatus: "BOOKING_REVISION_GET_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_BOOKING_REVISION_REQUEST_FAILED",
        errorMessage: error?.message || "Channex booking revision request failed.",
      };
    }
  }

  async acknowledgeBookingRevision(credentials, revisionId, { requestTimeoutMs = BOOKING_REQUEST_TIMEOUT_MS } = {}) {
    const apiKey = requireStr(credentials?.apiKey);
    const normalizedRevisionId = requireStr(revisionId);

    if (!apiKey) {
      return {
        success: false,
        revisionId: normalizedRevisionId,
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    if (!normalizedRevisionId) {
      return {
        success: false,
        revisionId: null,
        providerStatus: "INVALID_REQUEST",
        errorCode: "MISSING_BOOKING_REVISION_ID",
        errorMessage: "Channex booking revision acknowledge requires revisionId.",
      };
    }

    try {
      const { timedOut, value } = await runWithTimeout(requestTimeoutMs, async (signal) => {
        const url = new URL(`/api/v1/booking_revisions/${normalizedRevisionId}/ack`, CHANNEX_BASE_URL);
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "user-api-key": apiKey,
          },
          signal,
        });

        const rawText = await response.text();
        const parsed = parseJsonSafely(rawText);

        if (!response.ok) {
          return {
            success: false,
            revisionId: normalizedRevisionId,
            httpStatus: response.status,
            providerStatus: response.status === 401 ? "UNAUTHORIZED" : "BOOKING_REVISION_ACK_FAILED",
            errorCode:
              parsed?.errors?.code ||
              parsed?.error?.code ||
              `CHANNEX_BOOKING_ACK_${response.status}`,
            errorMessage:
              parsed?.errors?.title ||
              parsed?.error?.message ||
              `Channex booking revision acknowledge failed with status ${response.status}.`,
          };
        }

        return {
          success: true,
          revisionId: normalizedRevisionId,
          providerStatus: "ACKNOWLEDGED",
          errorCode: null,
          errorMessage: null,
        };
      });
      if (timedOut) {
        return {
          success: false,
          revisionId: normalizedRevisionId,
          httpStatus: null,
          timedOut: true,
          providerStatus: "BOOKING_REVISION_ACK_FAILED",
          errorCode: "CHANNEX_BOOKING_ACK_TIMEOUT",
          errorMessage: `Channex booking revision acknowledge timed out after ${requestTimeoutMs} ms.`,
        };
      }
      return value;
    } catch (error) {
      return {
        success: false,
        revisionId: normalizedRevisionId,
        httpStatus: null,
        providerStatus: "BOOKING_REVISION_ACK_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_BOOKING_ACK_REQUEST_FAILED",
        errorMessage: error?.message || "Channex booking revision acknowledge request failed.",
      };
    }
  }

  async sendMessage(credentials, { externalThreadId, text } = {}, options = {}) {
    const apiKey = requireStr(credentials?.apiKey);

    if (!apiKey) {
      return {
        success: false,
        providerMessageId: null,
        providerStatus: "INVALID_CREDENTIALS",
        errorCode: "MISSING_API_KEY",
        errorMessage: "Channex credentials must include apiKey.",
      };
    }

    const threadId = requireStr(externalThreadId);
    if (!threadId) {
      return {
        success: false,
        providerMessageId: null,
        providerStatus: "INVALID_REQUEST",
        errorCode: "MISSING_THREAD_ID",
        errorMessage: "Channex message send requires externalThreadId.",
      };
    }

    const requestTimeoutMs = options?.requestTimeoutMs;

    try {
      const { timedOut, value } = await runWithTimeout(requestTimeoutMs, async (signal) => {
        const url = new URL(`/api/v1/message_threads/${encodeURIComponent(threadId)}/messages`, CHANNEX_BASE_URL);
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "user-api-key": apiKey,
          },
          body: JSON.stringify({ message: { message: text } }),
          ...(signal ? { signal } : {}),
        });

        const rawText = await response.text();
        const parsed = parseJsonSafely(rawText);

        if (!response.ok) {
          return {
            success: false,
            providerMessageId: null,
            httpStatus: response.status,
            providerStatus: getProviderStatusForHttpStatus(response.status, "MESSAGE_SEND_FAILED"),
            errorCode:
              CHANNEX_MESSAGE_SEND_ERROR_CODES[response.status] ||
              parsed?.errors?.code ||
              parsed?.error?.code ||
              `CHANNEX_MESSAGE_SEND_${response.status}`,
            errorMessage:
              parsed?.errors?.title ||
              parsed?.error?.message ||
              `Channex message send failed with status ${response.status}.`,
          };
        }

        return {
          success: true,
          providerMessageId: requireStr(parsed?.data?.id),
          providerStatus: "SENT",
          errorCode: null,
          errorMessage: null,
        };
      });
      if (timedOut) {
        return {
          success: false,
          providerMessageId: null,
          providerStatus: "MESSAGE_SEND_FAILED",
          errorCode: "CHANNEX_MESSAGE_SEND_TIMEOUT",
          errorMessage: `Channex message send timed out after ${Math.trunc(Number(requestTimeoutMs))} ms.`,
        };
      }
      return value;
    } catch (error) {
      return {
        success: false,
        providerMessageId: null,
        providerStatus: "MESSAGE_SEND_FAILED",
        errorCode: error?.code || error?.name || "CHANNEX_MESSAGE_SEND_REQUEST_FAILED",
        errorMessage: error?.message || "Channex message send request failed.",
      };
    }
  }
}
