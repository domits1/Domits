
import { getIdToken } from "../../../services/getAccessToken";

export const API_REVIEW_BASE =
  "https://vk70rgm6z0.execute-api.eu-north-1.amazonaws.com/default";

const requestReviewPath = async (method, path, body) => fetch(`${API_REVIEW_BASE}${path}`, {
  method,
  headers: {
    Authorization: await getIdToken(),
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

export const saveHostResponse = async (reviewId, message, action = "publish", expectedUpdatedAt) => {
  const suffix = action === "publish" ? "/publish" : "";
  const response = await requestReviewPath(action === "edit" ? "PATCH" : "POST",
    `/reviews/${encodeURIComponent(reviewId)}/response${suffix}`,
    { message, ...(expectedUpdatedAt !== undefined ? { expectedUpdatedAt } : {}) });
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(payload?.message || "Could not save your response. Please try again.");
  return payload.response;
};

export const deleteHostResponse = async (reviewId) => {
  const response = await requestReviewPath("DELETE", `/reviews/${encodeURIComponent(reviewId)}/response`);
  if (!response.ok) {
    const payload = await parseResponse(response);
    throw new Error(payload?.message || "Could not delete your response. Please try again.");
  }
};

// The status lets the admin page tell "no approver role" apart from a failed request.
const reviewApprovalError = (response, payload, fallback) =>
  Object.assign(new Error(payload?.message || fallback), { status: response.status });

export const getAdminReviews = async (scope) => {
  const response = await requestReview("GET", { scope });
  const payload = await parseResponse(response);
  if (!response.ok) throw reviewApprovalError(response, payload, "Could not load reviews.");
  if (!Array.isArray(payload)) {
    throw reviewApprovalError(response, null, "Could not load reviews. The server returned an unexpected response. Please try again.");
  }
  return payload;
};

const requestModeration = async (method, fallback, query = {}, body) => {
  const response = await requestReview(method, { ...query, scope: "moderation" }, body);
  const payload = await parseResponse(response);
  if (!response.ok) throw reviewApprovalError(response, payload, fallback);
  return payload;
};

export const getReviewFlags = async (query) => {
  const payload = await requestModeration("GET", "Could not load the moderation queue.", query);
  if (!payload || !Array.isArray(payload.flags) ||
    payload.flags.some((flag) => !flag || typeof flag !== "object" || Array.isArray(flag)) ||
    !(payload.next_offset === null ||
      (Number.isSafeInteger(payload.next_offset) && payload.next_offset >= 0))) {
    throw new Error("Could not load the moderation queue. The server returned an unexpected response. Please try again.");
  }
  return payload;
};

export const flagReview = (reviewId, reason, notes) =>
  requestModeration("POST", "Could not flag this review.", {}, { review_id: reviewId, reason, notes });

export const resolveReviewFlag = (flagId) =>
  requestModeration("PATCH", "Could not resolve this flag.", {}, { flag_id: flagId });

export const getPendingApprovalReviews = () => getAdminReviews("pending-approval");

export const publishApprovedReview = async (reviewId) => {
  const response = await fetch(`${API_REVIEW_BASE}/reviews/${encodeURIComponent(reviewId)}/publish`, {
    method: "POST",
    headers: { Authorization: await getIdToken() },
  });
  const payload = await parseResponse(response);
  if (!response.ok) throw reviewApprovalError(response, payload, "Could not publish this review. Please try again.");
  return payload;
};

const ACCESS_TIMEOUT_MS = 5000;
const ACCESS_CACHE_MS = 5 * 60 * 1000;
let approvalAccessCache = null;

export const clearReviewApprovalAccessCache = () => { approvalAccessCache = null; };
if (typeof globalThis.addEventListener === "function") {
  globalThis.addEventListener("authChanged", clearReviewApprovalAccessCache);
}

// Cache only confirmed approval access, never denials or queue rows. Token scoping prevents
// sharing answers across accounts/sessions; the short TTL bounds role staleness.
export const hasReviewApprovalAccess = async () => {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => { controller.abort(); resolve(null); }, ACCESS_TIMEOUT_MS);
  });
  const check = async () => {
    const token = await getIdToken();
    if (controller.signal.aborted || !token) return null;
    if (approvalAccessCache?.token === token && approvalAccessCache.expiresAt > Date.now()) {
      const shared = approvalAccessCache;
      const allowed = await Promise.race([shared.answer, timeout]);
      // The shared request belongs to its first caller. If its deadline expires,
      // a later caller may retry using the time left on its own deadline.
      if (!shared.controller.signal.aborted || controller.signal.aborted) return allowed;
      if (approvalAccessCache === shared) approvalAccessCache = null;
    }
    const entry = { token, controller, expiresAt: Date.now() + ACCESS_CACHE_MS };
    approvalAccessCache = entry;
    const request = (async () => {
      try {
        const response = await fetch(`${API_REVIEW_BASE}/reviews?scope=pending-approval`, {
          method: "GET", headers: { Authorization: token }, signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) return false;
        if (!response.ok) return null;
        const payload = await parseResponse(response);
        return Array.isArray(payload) ? true : null;
      } catch {
        return null;
      }
    })();
    entry.answer = Promise.race([request, timeout]);
    const allowed = await entry.answer;
    if ((allowed !== true || controller.signal.aborted) && approvalAccessCache === entry) {
      approvalAccessCache = null;
    }
    return allowed;
  };
  try {
    return await Promise.race([check(), timeout]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

// updatedAt is the version the admin saw; the backend refuses the approval if the review changed since.
export const approveReview = async (reviewId, updatedAt) => {
  const response = await fetch(`${API_REVIEW_BASE}/reviews/${encodeURIComponent(reviewId)}/approve`, {
    method: "POST",
    headers: { Authorization: await getIdToken(), "Content-Type": "application/json" },
    body: JSON.stringify({ updated_at: updatedAt }),
  });
  const payload = await parseResponse(response);
  if (!response.ok) throw reviewApprovalError(response, payload, "Could not approve this review. Please try again.");
  return payload;
};

export const getPropertyRatingTrends = async (query) => {
  const response = await requestReview("GET", { ...query, scope: "property-trends" });
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(payload?.message || "Could not load rating trends. Please try again.");
  return payload;
};

export const getPropertyReviewPerformance = async (query) => {
  const response = await requestReview("GET", { ...query, scope: "property-performance" });
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(payload?.message || "Could not load review performance. Please try again.");
  return payload;
};

export const getPublicReviews = async (propertyId, offset = 0, signal, filters = {}) => {
  const query = new URLSearchParams({ offset: String(offset) });
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== "" && value !== undefined) query.set(key, String(value));
  });
  const response = await fetch(
    `${API_REVIEW_BASE}/properties/${encodeURIComponent(propertyId)}/reviews?${query}`, { signal },
  );
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(payload?.message || "Could not load reviews. Please try again.");
  return payload;
};

const parseResponse = async (response) => {
  const text = await response.text().catch(() => "");
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return { message: text };
  }
};

export const getHostReviewDashboard = async (hostId, offset = 0) => {
  const response = await requestReview("GET", { scope: "host-dashboard", limit: "10", offset: String(offset) });
  const data = await parseResponse(response);
  if (!response.ok) throw reviewApprovalError(response, data, "Could not load your host reviews. Please try again.");
  const score = value => value === null || (Number.isFinite(value) && value >= 1 && value <= 5);
  if (!data || data.host_id !== hostId || !score(data.overall_score)
    || !Number.isSafeInteger(data.review_count) || data.review_count < 0
    || !["communication", "responsiveness", "hospitality"].every(key => score(data.category_ratings?.[key]))
    || !Array.isArray(data.reviews) || data.reviews.length > 10
    || data.reviews.some(review => !review || typeof review.id !== "string" || !review.id
      || !Number.isFinite(review.overall_rating) || !score(review.overall_rating)
      || typeof review.title !== "string" || typeof review.public_review !== "string"
      || !Number.isFinite(review.created_at) || !Number.isFinite(new Date(review.created_at).getTime()))
    || !(data.next_offset === null || (data.next_offset === offset + 10 && data.next_offset <= 100000))) {
    throw new Error("Could not load your host reviews. The server returned an unexpected response.");
  }
  return data;
};

const readEditResponse = async (response) => {
  const payload = await parseResponse(response);

  if (!response.ok) {
    throw new Error(
      payload?.message ||
        "Could not access or update this review. Please try again."
    );
  }

  return payload;
};

const getReviewErrorMessage = (status, payload) => {
  if (status === 401)
    return "Please log in again before leaving a review.";

  if (status === 403)
    return "You can only review your own completed reservations.";

  if (status === 409)
    return "This reservation already has a review.";

  if (status === 400)
    return payload?.message || "Please check your review and try again.";

  return "Could not submit your review. Please try again.";
};

// Get an existing review
export const getEditableReview = async (reviewId) => {
  const token = await getIdToken();

  return readEditResponse(
    await fetch(
      `${API_REVIEW_BASE}/reviews?reviewId=${encodeURIComponent(reviewId)}`,
      {
        method: "GET",
        headers: {
          Authorization: token,
        },
      }
    )
  );
};

// Update an existing review
export const updateReview = async ({
  reviewId,
  rating,
  publicReview,
  updatedAt,
}) => {
  const token = await getIdToken();

  return readEditResponse(
    await fetch(
      `${API_REVIEW_BASE}/reviews?reviewId=${encodeURIComponent(reviewId)}`,
      {
        method: "PATCH",
        headers: {
          Authorization: token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          overall_rating: Number(rating),
          public_review: publicReview,
          updated_at: updatedAt,
        }),
      }
    )
  );
};

// Fetch written or received reviews
export const requestReview = async (method = "GET", query = {}, body) => {
  const { reviewId, ...parameters } = query;

  const path =
    reviewId === undefined || parameters.view === "history"
      ? "/reviews"
      : `/reviews/${encodeURIComponent(reviewId)}`;

  const search = new URLSearchParams({
    ...parameters,
    ...(reviewId !== undefined && parameters.view === "history" ? { reviewId } : {}),
  }).toString();

  const queryString = search ? "?" + search : "";
  return requestReviewPath(method, `${path}${queryString}`, body);
};

export const submitReviewForApproval = async (reviewId) => {
  const response = await fetch(`${API_REVIEW_BASE}/reviews/${encodeURIComponent(reviewId)}/publish`, {
    method: "POST",
    headers: { Authorization: await getIdToken() },
  });
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(getReviewErrorMessage(response.status, payload));
  return payload;
};

const getReviewFormData = async query => {
  const response = await requestReview("GET", query);
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(payload?.message || "Could not load review details. Please try again.");
  return payload;
};

export const getActiveReviewCategories = () => getReviewFormData({ scope: "active-categories" });
export const getBookingReview = bookingId => getReviewFormData({ scope: "booking-review", bookingId });

// Create a new review
export const createReview = async ({
  bookingId,
  reviewType,
  rating,
  title,
  publicReview,
  privateFeedback,
  domitsPrivateFeedback,
  categoryRatings,
}) => {
  const token = await getIdToken();

  const response = await fetch(`${API_REVIEW_BASE}/reviews`, {
    method: "POST",
    headers: {
      Authorization: token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      booking_id: bookingId,
      ...(reviewType ? { review_type: reviewType } : {}),
      overall_rating: Number(rating),
      title,
      public_review: publicReview,
      private_feedback: privateFeedback,
      ...(domitsPrivateFeedback ? { domits_private_feedback: domitsPrivateFeedback } : {}),
      ...(categoryRatings ? { category_ratings: categoryRatings } : {}),
    }),
  });

  const payload = await parseResponse(response);

  if (!response.ok) {
    throw Object.assign(new Error(getReviewErrorMessage(response.status, payload)), { status: response.status });
  }

  return payload;
};

export async function reviewSchedule(propertyId, settings, signal) {
  const query = new URLSearchParams({ scope: "property-review-schedule", propertyId });
  const response = await fetch(`${API_REVIEW_BASE}/reviews?${query}`, {
    method: settings === undefined ? "GET" : "PATCH", signal,
    headers: { Authorization: await getIdToken(), "Content-Type": "application/json" },
    ...(settings === undefined ? {} : { body: JSON.stringify(settings) }),
  });
  const payload = await parseResponse(response);
  if (response.status === 404) throw new Error("Review preferences are unavailable for this property. Only property owners and active Property Operations Managers can manage them.");
  if (!response.ok) throw new Error(payload?.message || "Could not save review preferences.");
  return payload;
}

export const publishReview = async (reviewId) => {
  const response = await fetch(
    `${API_REVIEW_BASE}/reviews/${encodeURIComponent(reviewId)}/publish`,
    { method: "POST", headers: { Authorization: await getIdToken() } }
  );
  const payload = await parseResponse(response);
  if (!response.ok) throw new Error(payload?.message || "Could not publish your review. Please try again.");
  const published = payload?.status === "PUBLISHED" && payload?.publication_status === "PUBLISHED";
  const pending = ["PENDING_APPROVAL", "APPROVED"].includes(payload?.status) && payload?.publication_status === "UNPUBLISHED";
  if (!published && !pending) {
    throw new Error("Publication could not be confirmed. Please retry.");
  }
  return payload;
};
