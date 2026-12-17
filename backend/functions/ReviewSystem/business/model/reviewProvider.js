/**
 * @typedef {object} ExternalReview
 * @property {string} externalReviewId
 * @property {string} externalPropertyId
 * @property {string|null} externalReservationId
 * @property {string|null} externalBookingId
 * @property {string|null} externalChannelId
 * @property {"airbnb"|"booking.com"|"expedia"|"unknown"} source
 * @property {string|null} guestName
 * @property {string|null} content
 * @property {number|null} overallScore
 * @property {{category: string, score: number}[]} scores
 * @property {string|null} receivedAt
 * @property {string|null} insertedAt
 * @property {string|null} updatedAt
 * @property {string|null} reply
 * @property {boolean|null} isReplied
 * @property {string[]} tags
 * @property {Record<string, unknown>} providerMetadata
 */

/**
 * Property-scoped provider contract. Construct providers for a verified Domits
 * identity and listing. Keep write and synchronization capabilities separate.
 * @typedef {object} ReviewProvider
 * @property {(params?: {page?: number, limit?: number, direction?: "asc"|"desc"}) =>
 *   Promise<{reviews: ExternalReview[], page: number, limit: number, total: number}>} getReviews
 * @property {(reviewId: string) => Promise<ExternalReview>} getReview
 */

export class ReviewProviderError extends Error {
  constructor(code, { status = null, retryable = false, retryAfterMs = null } = {}) {
    super(`Review provider request failed (${code}).`);
    this.name = "ReviewProviderError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}
