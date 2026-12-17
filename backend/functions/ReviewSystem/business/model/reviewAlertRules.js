import { createHash } from "node:crypto";
import { isPublished } from "./reviewRules.js";

export const ALERT_TYPES = Object.freeze({
  NEW_REVIEW: "NEW_REVIEW", LOW_RATING: "LOW_RATING",
  DECLINING_RATING: "DECLINING_RATING", RESPONSE_OVERDUE: "RESPONSE_OVERDUE",
});
export const ADMIN_ALERT_TYPES = Object.freeze({
  REVIEW_PENDING_APPROVAL: "REVIEW_PENDING_APPROVAL", REVIEW_FLAGGED: "REVIEW_FLAGGED",
  REVIEW_PENDING_PUBLICATION: "REVIEW_PENDING_PUBLICATION",
});
export const GUEST_ALERT_TYPES = Object.freeze({
  REVIEW_APPROVED: "REVIEW_APPROVED", REVIEW_REJECTED: "REVIEW_REJECTED",
  REVIEW_PUBLISHED: "REVIEW_PUBLISHED", HOST_RESPONDED: "HOST_RESPONDED",
});
export const DEFAULT_RESPONSE_OVERDUE_HOURS = 72;
const HOUR_MS = 3_600_000;
const id = (value) => typeof value === "string" && value.trim().length > 0;
const timestamp = (value) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function responseOverdueHours(value) {
  const hours = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof hours === "number" && Number.isFinite(hours) && hours > 0
    && Number.isSafeInteger(hours * HOUR_MS) && hours * HOUR_MS > 0
    ? hours : DEFAULT_RESPONSE_OVERDUE_HOURS;
}

function eligible(review) {
  const rating = review?.overall_rating;
  return review && isPublished(review) && review.review_type === "GUEST_TO_PROPERTY"
    && review.deletedAt == null && review.deleted_at == null
    && id(review.id) && id(review.host_id) && id(review.property_id)
    && typeof rating === "number" && rating >= 1 && rating <= 5 && Number.isInteger(rating * 2);
}

function candidate(type, recipientUserId, propertyId, reviewId, eventTimestamp, identity) {
  return { type, recipientUserId, propertyId, ...(reviewId ? { reviewId } : {}),
    eventKey: createHash("sha256")
      .update(JSON.stringify([type, recipientUserId, propertyId, reviewId ?? null, ...identity])).digest("hex"),
    eventTimestamp };
}

// publishedAt must be the original publication event time in epoch milliseconds.
// Review.updated_at is mutable (including when flagged) and is not a publication clock.
// A missing previousReview represents the initial publication event or a snapshot replay.
export class ReviewAlertRules {
  static newReview({ review, previousReview, publishedAt } = {}) {
    if (!eligible(review) || !timestamp(publishedAt)
      || (previousReview && isPublished(previousReview))) return null;
    return { overallRating: review.overall_rating, ...candidate(ALERT_TYPES.NEW_REVIEW, review.host_id, review.property_id,
      review.id, publishedAt, [publishedAt]) };
  }

  static lowRating({ review, publishedAt } = {}) {
    if (!eligible(review) || !timestamp(publishedAt) || review.overall_rating > 2) return null;
    return { overallRating: review.overall_rating, ...candidate(ALERT_TYPES.LOW_RATING, review.host_id, review.property_id,
      review.id, publishedAt, [publishedAt]) };
  }

  static responseOverdue({ review, responses, publishedAt, now, overdueHours } = {}) {
    if (!eligible(review) || !timestamp(publishedAt) || !timestamp(now)
      || !Array.isArray(responses)) return null;
    const deadline = publishedAt + responseOverdueHours(overdueHours) * HOUR_MS;
    if (!timestamp(deadline) || now < deadline) return null;
    const answered = responses.some((response) => response?.reviewId === review.id
      && response.authorRole === "host" && response.status === "published"
      && response.deletedAt == null && timestamp(response.publishedAt) && response.publishedAt <= now);
    return answered ? null : { overallRating: review.overall_rating, ...candidate(ALERT_TYPES.RESPONSE_OVERDUE, review.host_id,
      review.property_id, review.id, deadline, [publishedAt]) };
  }

  // Consume the existing getPropertyRatingTrendPage result; its SQL applies the
  // configured decline threshold, minimum sample sizes and review eligibility.
  // Window bounds validate the query context; identity is the UTC calendar month of its end.
  static decliningRating({ trend, recipientUserId, previousStart, currentStart, endExclusive } = {}) {
    if (trend?.trend_status !== "DECLINING" || !id(trend.property_id) || !id(recipientUserId)
      || ![previousStart, currentStart, endExclusive].every(timestamp)
      || previousStart >= currentStart || currentStart >= endExclusive) return null;
    const date = new Date(endExclusive);
    if (!Number.isFinite(date.getTime())) return null;
    const period = date.toISOString().slice(0, 7);
    return { previousRating: trend.previous_average_rating, currentRating: trend.current_average_rating,
      ...candidate(ALERT_TYPES.DECLINING_RATING, recipientUserId, trend.property_id,
      undefined, endExclusive, [period]) };
  }

  // Only consume persisted snapshots from ReviewAdminAlertCandidateService.
  // Event time comes from the immutable transactionally persisted work payload.
  static administrator({ type, review, flag, recipients = [], eventTimestamp } = {}) {
    if (!Object.values(ADMIN_ALERT_TYPES).includes(type) || !review
      || review.review_type !== "GUEST_TO_PROPERTY" || !id(review.id) || !id(review.property_id)
      || review.deletedAt != null || review.deleted_at != null || !Array.isArray(recipients)) return [];
    let identity = [review.status];
    if (type === ADMIN_ALERT_TYPES.REVIEW_FLAGGED) {
      if (!["PENDING_APPROVAL", "APPROVED", "PUBLISHED"].includes(review.status)
        || review.publication_status !== (review.status === "PUBLISHED" ? "PUBLISHED" : "UNPUBLISHED")
        || !id(flag?.id) || flag.review_id !== review.id || flag.status !== "PENDING") return [];
      eventTimestamp = flag.created_at;
      identity = [flag.id];
    } else {
      const status = type === ADMIN_ALERT_TYPES.REVIEW_PENDING_APPROVAL ? "PENDING_APPROVAL" : "APPROVED";
      if (review.status !== status || review.publication_status !== "UNPUBLISHED") return [];
    }
    if (!timestamp(eventTimestamp) || eventTimestamp > 8640000000000000) return [];
    return [...new Set(recipients.filter(id))].map(recipient => candidate(type, recipient,
      review.property_id, review.id, eventTimestamp, identity));
  }

  // Internal rule boundary: use committed backend snapshots, never request bodies.
  // eventTimestamp is the immutable status-transition time (epoch milliseconds),
  // not mutable review.updated_at. HOST_RESPONDED uses response.publishedAt.
  static guest({ type, review, previousReview, response, previousResponse, eventTimestamp } = {}) {
    const validId = value => id(value) && value === value.trim() && value.length <= 255;
    const guestReview = value => value?.review_type === "GUEST_TO_PROPERTY"
      && [value.id, value.property_id, value.reviewer_user_id].every(validId)
      && value.deletedAt == null && value.deleted_at == null;
    if (!Object.values(GUEST_ALERT_TYPES).includes(type) || !guestReview(review)) return [];
    let identity = [review.status];
    if (type === GUEST_ALERT_TYPES.HOST_RESPONDED) {
      if (!isPublished(review) || !validId(response?.id) || response.reviewId !== review.id
        || response.authorRole !== "host" || response.status !== "published"
        || response.deletedAt != null || response.deleted_at != null
        || (previousResponse && (previousResponse.id !== response.id
          || previousResponse.reviewId !== review.id || previousResponse.authorRole !== "host"
          || !["draft", "deleted"].includes(previousResponse.status)
          || (previousResponse.status === "draft" && previousResponse.deletedAt != null)
          || previousResponse.publishedAt != null))) return [];
      eventTimestamp = response.publishedAt;
      identity = [response.id, eventTimestamp];
    } else {
      if (!guestReview(previousReview) || previousReview.id !== review.id
        || previousReview.property_id !== review.property_id
        || previousReview.reviewer_user_id !== review.reviewer_user_id
        || previousReview.publication_status !== "UNPUBLISHED") return [];
      const from = type === GUEST_ALERT_TYPES.REVIEW_PUBLISHED ? ["APPROVED"]
        : type === GUEST_ALERT_TYPES.REVIEW_REJECTED ? ["PENDING_APPROVAL", "APPROVED"] : ["PENDING_APPROVAL"];
      const to = { REVIEW_APPROVED: "APPROVED", REVIEW_REJECTED: "REJECTED", REVIEW_PUBLISHED: "PUBLISHED" }[type];
      if (!from.includes(previousReview.status) || review.status !== to
        || review.publication_status !== (to === "PUBLISHED" ? "PUBLISHED" : "UNPUBLISHED")) return [];
    }
    if (!timestamp(eventTimestamp) || eventTimestamp > 8640000000000000) return [];
    return [candidate(type, review.reviewer_user_id, review.property_id, review.id, eventTimestamp, identity)];
  }

  static evaluateReview(input) {
    return [this.newReview(input), this.lowRating(input), this.responseOverdue(input)].filter(Boolean);
  }
}
