import { REVIEW_APPROVER_ROLES, isReviewAdministrator } from "../../auth/reviewAdministrator.js";
import { ReviewAlertProcessingService } from "./reviewAlertProcessingService.js";
import { MAX_REVIEW_REQUEST_ATTEMPTS } from "../../util/constant/reviewRequest.js";
import { ReviewRequestNotifier } from "./reviewRequestNotifier.js";
import { reviewEmailUrl } from "./reviewInvitationEmail.js";
import { randomUUID } from "node:crypto";
import { ReviewRepository } from "../../data/reviewRepository.js";
import { BadRequestException } from "../../util/exception/badRequestException.js";
import { ConflictException } from "../../util/exception/conflictException.js";
import { ForbiddenException } from "../../util/exception/forbiddenException.js";
import { NotFoundException } from "../../util/exception/notFoundException.js";
import { UnauthorizedException } from "../../util/exception/unauthorizedException.js";
import { assertCaller, assertEligibleBooking, assertId, GUEST_REVIEW_TYPES, INVALID_TEXT_CONTROLS, isPublished, requireReview, RESERVATION_REVIEW_TYPE } from "../model/reviewRules.js";
import { DomitsAdminReviewService } from "./domitsAdminReviewService.js";
import { HostReviewService } from "./hostReviewService.js";

import { completedStayError } from "../../util/verifiedStay.js";

const REVIEW_MIN_LENGTH = 1;
const REVIEW_MAX_LENGTH = 500;
const GUEST_REVIEW_TYPE = "GUEST_TO_PROPERTY";

const EDITABLE_FIELDS = new Set(["overall_rating", "title", "public_review", "private_feedback", "category_ratings"]);
const toReviewView = (review) => ({
  id: review.id, booking_id: review.booking_id, property_id: review.property_id,
  reviewer_user_id: review.reviewer_user_id, reviewee_user_id: review.reviewee_user_id,
  review_type: review.review_type, overall_rating: Number(review.overall_rating),
  title: review.title, public_review: review.public_review,
  verification_status: review.verification_status, publication_status: review.publication_status,
  status: review.status, created_at: review.created_at, updated_at: review.updated_at,
});
const toPendingReviewView = (review) => ({
  ...toReviewView(review), has_pending_flag: review.has_pending_flag === true, property_title: review.property_title ?? null,
  property_city: review.property_city ?? null, property_country: review.property_country ?? null,
  property_image_key: review.property_image_key ?? null, guest_name: review.guest_name ?? null,
});
const toResponseView = (response) => ({
  id: response.id, reviewId: response.reviewId, authorRole: response.authorRole,
  status: response.status, message: response.message, createdAt: response.createdAt,
  updatedAt: response.updatedAt, publishedAt: response.publishedAt,
});
const isDuplicateBookingReviewError = (error) => {
  const databaseError = error?.driverError || error;
  return (
    databaseError?.code === "23505" &&
    /\breview_booking_type_reviewer_unique(?:_test)?\b/.test(
      `${databaseError.constraint || ""} ${databaseError.message || ""}`
    )
  );
};

export class ReviewService {
  async getHostReviews(userId, query = {}) {
    const publicView = query.scope === "host-public";
    if (!publicView) this.assertCaller(userId);
    const allowed = publicView ? ["scope", "hostId", "limit", "offset"] : ["scope", "limit", "offset"];
    if (Object.keys(query).some(key => !allowed.includes(key))) throw new BadRequestException("Unsupported host review parameter.");
    const hostId = publicView ? query.hostId : userId;
    this.assertId(hostId, "host ID");
    const pagination = this.parseReviewPagination(query);
    if (pagination.offset > 100000) throw new BadRequestException("Invalid host review offset.");
    return this.repository.getHostReviewPage(hostId.trim(), { ...pagination, now: this.now() });
  }

  #hostReviewService;
  #domitsAdminReviewService;

  async getPublicReviews(propertyId, offset = "0", filters = {}) {
    if (typeof propertyId !== "string" || !propertyId.trim()) {
      throw new BadRequestException("A property ID is required.");
    }
    if (typeof offset !== "string" || !/^(0|[1-9]\d*)$/.test(offset)
      || !Number.isSafeInteger(Number(offset)) || Number(offset) > 100000) {
      throw new BadRequestException("Invalid review page offset.");
    }
    const allowed = ["minRating", "maxRating", "startDate", "endDate", "sort", "cursor"];
    if (Object.keys(filters).some((key) => !allowed.includes(key))) {
      throw new BadRequestException("Unsupported review filter.");
    }
    const rating = (value, fallback) => {
      if (value === undefined) return fallback;
      if (typeof value !== "string" || !/^[1-5]$/.test(value)) {
        throw new BadRequestException("Ratings must be whole numbers from 1 to 5.");
      }
      return Number(value);
    };
    const date = (value) => {
      if (value === undefined) return undefined;
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        throw new BadRequestException("Dates must use YYYY-MM-DD.");
      }
      const timestamp = Date.parse(`${value}T00:00:00.000Z`);
      if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== value) {
        throw new BadRequestException("Invalid review date.");
      }
      return timestamp;
    };
    const minRating = rating(filters.minRating, 1), maxRating = rating(filters.maxRating, 5);
    const start = date(filters.startDate), end = date(filters.endDate), sort = filters.sort ?? "recent";
    if (minRating > maxRating || (start !== undefined && end !== undefined && start > end)) {
      throw new BadRequestException("Invalid review filter range.");
    }
    if (!["recent", "highest", "lowest"].includes(sort)) throw new BadRequestException("Unsupported review sort.");
    let cursor;
    if (filters.cursor !== undefined) {
      try {
        if (typeof filters.cursor !== "string" || filters.cursor.length > 2048
          || !/^[A-Za-z0-9_-]+$/.test(filters.cursor) || sort !== "recent" || Number(offset) !== 0) throw new Error();
        cursor = JSON.parse(Buffer.from(filters.cursor, "base64url").toString("utf8"));
        if (!cursor || cursor.propertyId !== propertyId.trim() || !Number.isSafeInteger(cursor.date)
          || cursor.date < 0 || typeof cursor.id !== "string" || !cursor.id.trim() || cursor.id.length > 255) throw new Error();
      } catch {
        throw new BadRequestException("Invalid recent-review cursor.");
      }
    }
    const result = await this.repository.getPublicReviewPage(propertyId.trim(), Number(offset), {
      minRating, maxRating, start, endExclusive: end === undefined ? undefined : end + 86400000, sort, cursor,
    });
    if (!result) throw new NotFoundException("Property not found.");
    return result;
  }

  constructor({ repository = new ReviewRepository(), now = () => Date.now(),
    canReadPrivateFeedback = async ({ userId, review }) =>
      review.reviewer_user_id === userId || review.host_id === userId,
    canPublishReview = async ({ userId, review }) => review.reviewer_user_id === userId,
    notifier, alerts = new ReviewAlertProcessingService(), editWindowMs = Number(process.env.REVIEW_EDIT_WINDOW_MS) } = {}) {
    this.repository = repository;
    this.notifier = notifier;
    this.alerts = alerts;
    this.now = now;
    this.canReadPrivateFeedback = canReadPrivateFeedback;
    this.canPublishReview = canPublishReview;
    this.#hostReviewService = new HostReviewService({ repository, now: () => this.now() });
    this.#domitsAdminReviewService = new DomitsAdminReviewService({
      repository,
      canReadPrivateFeedback: (context) => this.canReadPrivateFeedback(context),
    });
    this.editWindowMs =
      Number.isSafeInteger(editWindowMs) && editWindowMs > 0
        ? editWindowMs
        : 0;
  }

  async saveHostResponse(user, reviewId, body, action) {
    const response = await this.#hostReviewService.saveHostResponse(user, reviewId, body, action);
    if (response.status === "published") await this.notifyGuest("HOST_RESPONDED", reviewId.trim(), response.id);
    return response;
  }

  async getResponseEligibleReviews(username) {
    return this.#hostReviewService.getResponseEligibleReviews(username);
  }

  async authorizeManagedProperty(callerUserId, propertyId) {
    return this.#hostReviewService.authorizeManagedProperty(callerUserId, propertyId);
  }

  async getPropertyRatingTrends(username, query) {
    return this.#hostReviewService.getPropertyRatingTrends(username, query);
  }

  async getPropertyReviewPerformance(userId, propertyId, query) {
    return this.#hostReviewService.getPropertyReviewPerformance(userId, propertyId, query);
  }

  async getPropertyCategoryRatings(userId, propertyId) {
    return this.#hostReviewService.getPropertyCategoryRatings(userId, propertyId);
  }

  async getPropertyReviewScore(userId, propertyId) {
    return this.#hostReviewService.getPropertyReviewScore(userId, propertyId);
  }

  async deleteReviewResponse(user, reviewId) {
    return this.#hostReviewService.deleteReviewResponse(user, reviewId);
  }

  assertHostResponseIdentity(user) {
    return this.#hostReviewService.assertHostResponseIdentity(user);
  }

  async getPrivateFeedback(userId, reviewId) {
    return this.#domitsAdminReviewService.getPrivateFeedback(userId, reviewId);
  }

  async reviewSchedule(userId, propertyId, settings) {
    this.assertCaller(userId);
    this.assertId(propertyId, "property ID");
    const id = propertyId.trim();
    if (!await this.repository.findScheduleManagedProperty(id, userId)) throw new NotFoundException("Property not found.");
    if (settings === undefined) return this.repository.getReviewSchedule(id);
    if (!settings || Array.isArray(settings) || typeof settings.enabled !== "boolean" ||
        ![0, 24, 48, 72].includes(settings.delayHours) ||
        Object.keys(settings).some(key => !["enabled", "delayHours"].includes(key))) {
      throw new BadRequestException("Provide enabled and a delay of 0, 24, 48 or 72 hours.");
    }
    return this.repository.saveReviewSchedule(id, settings);
  }

  async isReviewRequestDue(booking) {
    const settings = await this.repository.getReviewSchedule(booking.property_id);
    const now = this.now();
    return settings.enabled && !completedStayError(booking, now) &&
      Number.isSafeInteger(Number(booking.departuredate)) &&
      Number(booking.departuredate) + settings.delayHours * 3600000 <= now;
  }

  reviewRequestFrontendUrl() {
    try {
      const configured = process.env.FRONTEND_URL || "https://domits.com";
      const validated = reviewEmailUrl(configured);
      const url = new URL(validated);
      if (!validated || /['"]/.test(configured) || !/^https?:\/\//i.test(configured)
        || !["http:", "https:"].includes(url.protocol)) throw new Error();
      return url;
    } catch {
      throw Object.assign(new Error("FRONTEND_URL must be an absolute HTTPS URL (HTTP localhost requires development mode and ALLOW_LOCAL_REVIEW_EMAIL_URLS=true)."), { code: "INVALID_FRONTEND_URL" });
    }
  }

  async processReviewRequests(context) {
    const frontendUrl = this.reviewRequestFrontendUrl();
    const bookings = await this.repository.findReviewRequestCandidates(this.now());
    const results = [];
    for (const booking of bookings) {
      try {
        const result = await this.processReviewRequest(booking, context, {
          processedCount: results.length, unprocessedCandidateCount: bookings.length - results.length,
        }, frontendUrl);
        if (result.status === "TIME_BUDGET_EXHAUSTED") break;
        results.push(result);
      } catch (error) {
        this.logReviewRequestFailure("REVIEW_REQUEST_PROCESSING_FAILED", booking.id, null, error);
        results.push({ bookingId: booking.id, status: "RECONCILIATION_REQUIRED" });
      }
    }
    return results;
  }

  logReviewRequestFailure(event, bookingId, requestId, error) {
    console.error(JSON.stringify({ event, bookingId, requestId,
      errorType: error?.name || "Error", errorCode: error?.code || "UNKNOWN",
      dependency: error?.dependency, requiresReconciliation: true }));
  }

  async processReviewRequest(candidate, context, progress = { processedCount: 0, unprocessedCandidateCount: 1 },
    frontendUrl = this.reviewRequestFrontendUrl()) {
    if (!await this.isReviewRequestDue(candidate)) return { bookingId: candidate.id, status: "DEFERRED" };
    const remainingTimeMs = context?.getRemainingTimeInMillis?.();
    if (remainingTimeMs < 30000) {
      console.warn(JSON.stringify({ event: "REVIEW_REQUEST_TIME_BUDGET_EXHAUSTED", remainingTimeMs, ...progress }));
      return { bookingId: candidate.id, status: "TIME_BUDGET_EXHAUSTED" };
    }
    const request = await this.repository.claimReviewRequest(candidate, this.now());
    if (!request) return { bookingId: candidate.id, status: "SKIPPED" };
    let status = "CANCELLED";
    let deliveryStarted = false;
    try {
      const booking = await this.repository.findBookingById(candidate.id);
      const valid = booking && ["guestid", "hostid", "property_id"].every(key =>
        typeof booking[key] === "string" && booking[key].trim() && booking[key] === candidate[key]);
      if (valid && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(booking.guestid) && Number.isSafeInteger(Number(booking.departuredate)) && !completedStayError(booking, this.now())) {
        const existing = await this.repository.findReviewByBookingTypeAndReviewer({
          booking_id: booking.id, reviewer_user_id: booking.guestid, review_type: "GUEST_TO_PROPERTY",
        });
        if (!existing) {
          if (!await this.isReviewRequestDue(booking)) {
            await this.repository.releaseUnsentReviewRequest(request.id, this.now());
            return { bookingId: booking.id, status: "DEFERRED" };
          }
          this.notifier ??= new ReviewRequestNotifier();
          if (context?.getRemainingTimeInMillis?.() < 25000) {
            throw Object.assign(new Error("Insufficient review request time budget."), { code: "TIME_BUDGET_EXHAUSTED" });
          }
          deliveryStarted = true;
          await this.notifier.send(booking, frontendUrl);
          status = "SENT";
        }
      }
    } catch (error) {
      const retryable = !deliveryStarted || error.safeToRetry === true;
      const exhausted = request.sendCount >= MAX_REVIEW_REQUEST_ATTEMPTS;
      status = retryable && !exhausted ? "OPEN" : "FAILED";
      if (!retryable && error.terminal !== true) {
        this.logReviewRequestFailure("REVIEW_REQUEST_DELIVERY_FAILED", candidate.id, request.id, error);
      } else {
        console.error(JSON.stringify({ event: "REVIEW_REQUEST_PREPARATION_FAILED", status, attempts: request.sendCount,
          terminal: error.terminal === true || exhausted, bookingId: candidate.id,
          requestId: request.id, errorCode: error?.code || "UNKNOWN", dependency: error?.dependency, requiresReconciliation: false }));
      }
    }
    await this.repository.finishReviewRequest(request.id, status, this.now());
    return { bookingId: candidate.id, requestId: request.id, status };
  }

  editDeadline(review) {
    const createdAt = Number(review.created_at);
    const deadline = createdAt + this.editWindowMs;
    return this.editWindowMs && Number.isSafeInteger(createdAt) && createdAt > 0
      && Number.isSafeInteger(deadline) ? deadline : 0;
  }

  async getEditableReview(callerUserId, reviewId) {
    this.assertCaller(callerUserId);
    if (typeof reviewId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reviewId)) {
      throw new BadRequestException("A valid review ID is required.");
    }
    const review = await this.repository.findReviewById(reviewId);
    if (!review || ["DELETED", "REJECTED"].includes(review.status)) throw new NotFoundException("Review not found.");
    if (String(review.reviewer_user_id) !== String(callerUserId)) {
      throw new ForbiddenException("You can only edit your own reviews.");
    }
    if (review.status !== "DRAFT" || review.publication_status !== "UNPUBLISHED") {
      throw new ConflictException("Only unpublished drafts can be edited.");
    }
    const timestamp = this.now();
    if (timestamp < Number(review.created_at) || timestamp >= this.editDeadline(review)) {
      throw new ForbiddenException("The review editing period has ended or editing is unavailable.");
    }
    return { id: review.id, overall_rating: review.overall_rating,
      public_review: review.public_review, updated_at: Number(review.updated_at) };
  }

  async updateEditableReview(callerUserId, reviewId, data) {
    const review = await this.getEditableReview(callerUserId, reviewId);
    const allowed = new Set(["overall_rating", "public_review", "updated_at"]);
    if (!data || typeof data !== "object" || Array.isArray(data)
      || Object.keys(data).some((key) => !allowed.has(key))) {
      throw new BadRequestException("Only the rating, written review, and update version may be submitted.");
    }
    const publicReview = this.validateReviewPayload({
      booking_id: reviewId, title: "Existing review", overall_rating: data.overall_rating, public_review: data.public_review,
    });
    if (!Number.isSafeInteger(data.updated_at) || data.updated_at < 0 || data.updated_at >= Number.MAX_SAFE_INTEGER) {
      throw new BadRequestException("A valid review update version is required.");
    }
    if (data.updated_at !== review.updated_at) {
      throw new ConflictException("This review has changed. Reload it before editing.");
    }
    const result = await this.repository.updateEditableReview({
      id: reviewId, guestId: callerUserId, previousUpdatedAt: data.updated_at,
      editWindowMs: this.editWindowMs, now: this.now,
      overallRating: data.overall_rating, publicReview,
    });
    if (!result.affected) {
      throw new ConflictException("The review changed or its editing period ended. Reload the review.");
    }
    return { id: reviewId, overall_rating: data.overall_rating,
      public_review: publicReview, updated_at: result.updated_at };
  }

  async getReviews(callerUserId, scope = "written") {
    this.assertCaller(callerUserId);
    if (!["written", "received"].includes(scope)) {
      throw new BadRequestException("scope must be written or received.");
    }
    const reviews = await this.repository.findForUser(callerUserId, scope);
    return reviews.filter((review) => scope === "written"
      ? String(review.reviewer_user_id) === callerUserId && !["DELETED", "REJECTED"].includes(review.status)
      : String(review.reviewee_user_id) === callerUserId && isPublished(review)).map((review) => ({
        ...toReviewView(review), rating: Number(review.overall_rating), content: review.public_review, date: review.created_at,
        ...(scope === "received" ? { guest_name: review.guest_name ?? null } : {}),
        can_edit: scope === "written" && review.status === "DRAFT" && review.publication_status === "UNPUBLISHED" && this.now() >= Number(review.created_at) && this.now() < this.editDeadline(review),
        edit_expires_at: scope === "written" ? this.editDeadline(review) : 0,
      }));
  }

  async deleteReview(callerUserId, reviewId) {
    this.assertCaller(callerUserId);
    this.assertId(reviewId, "review ID");
    const review = await this.repository.findById(reviewId.trim());
    if (!review || ["DELETED", "REJECTED"].includes(review.status)) {
      throw new NotFoundException("Review not found.");
    }
    if (String(review.reviewer_user_id) !== String(callerUserId)) {
      throw new ForbiddenException("You can only delete your own review.");
    }
    const result = await this.repository.softDelete(review.id, callerUserId, this.now());
    if (result.affected !== 1) throw new NotFoundException("Review not found.");
  }

  parseReviewPagination(query) {
    for (const key of ["limit", "offset"]) {
      if (query[key] !== undefined && (typeof query[key] !== "string" || !/^\d+$/.test(query[key]))) {
        throw new BadRequestException("Pagination values must be integers.");
      }
    }
    const limit = Number(query.limit ?? 20);
    const offset = Number(query.offset ?? 0);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
        !Number.isSafeInteger(offset) || offset < 0) {
      throw new BadRequestException("limit must be between 1 and 100; offset must be a non-negative integer.");
    }
    return { limit, offset };
  }

  async getPublicPropertyReviews(propertyId, query = {}) {
    this.assertId(propertyId, "property ID");
    const reviews = await this.repository.findPublicForProperty(propertyId.trim(), this.parseReviewPagination(query));
    return reviews.map((review) => ({
      id: review.id, property_id: review.property_id, overall_rating: Number(review.overall_rating),
      title: review.title, public_review: review.public_review, created_at: review.created_at,
      categoryRatings: review.categoryRatings ?? {},
      response: review.response?.status === "published" && review.response.deletedAt == null
        ? toResponseView(review.response) : null,
    }));
  }

  async getReviewById(userId, reviewId) {
    this.assertCaller(userId);
    const review = await this.requireReview(reviewId);
    if (String(review.reviewer_user_id) !== userId && !isPublished(review)) {
      throw new NotFoundException("Review not found.");
    }
    return toReviewView(review);
  }

  async updateReview(userId, reviewId, changes) {
    this.assertCaller(userId);
    this.assertObject(changes);
    const keys = Object.keys(changes);
    if (!keys.length || keys.some((key) => !EDITABLE_FIELDS.has(key))) {
      throw new BadRequestException("Provide only editable review fields.");
    }
    const review = await this.requireReview(reviewId);
    if (String(review.reviewer_user_id) !== userId) throw new ForbiddenException("You can only update your own review.");
    if (review.status !== "DRAFT" || review.publication_status !== "UNPUBLISHED") {
      throw new ConflictException("Only unpublished draft reviews can be edited.");
    }
    const publicReview = this.validateReviewPayload({ ...review, overall_rating: Number(review.overall_rating), ...changes });
    if (changes.category_ratings !== undefined && Object.keys(changes.category_ratings).length) {
      const supported = await this.repository.findActiveCategoryKeys(review.review_type);
      if (Object.keys(changes.category_ratings).some((key) => !supported.has(key))) {
        throw new BadRequestException("Unsupported rating category.");
      }
    }
    const fields = { updated_at: this.now() };
    for (const key of keys) {
      if (key === "category_ratings") continue;
      const value = changes[key];
      if (key === "public_review") {
        fields[key] = this.normalizePublicReview(value);
      } else if (key === "private_feedback") {
        fields[key] = this.normalizeOptionalText(value);
      } else {
        fields[key] = typeof value === "string" ? value.trim() : value;
      }
    }
    if (Object.hasOwn(changes, "public_review")) fields.public_review = publicReview;
    const updated = await this.repository.updateDraft({ reviewId: review.id, reviewerUserId: userId,
      expectedUpdatedAt: review.updated_at, fields, categoryRatings: changes.category_ratings });
    if (!updated) throw new ConflictException("Review changed. Reload it before editing.");
    return toReviewView(updated);
  }

  async getDomitsPrivateFeedback(userId, reviewId, { isAuthorizedStaff = false } = {}) {
    this.assertCaller(userId);
    this.assertId(reviewId, "review ID");
    const review = await this.repository.findDomitsPrivateFeedbackByReviewId(reviewId.trim());
    if (!review || ["DELETED", "REJECTED"].includes(review.status)) throw new NotFoundException("Review not found.");
    if (review.reviewer_user_id !== userId && isAuthorizedStaff !== true) {
      throw new ForbiddenException("You cannot access this Domits private feedback.");
    }
    return { review_id: review.id, booking_id: review.booking_id, property_id: review.property_id,
      reviewer_user_id: review.reviewer_user_id, domits_private_feedback: review.domits_private_feedback ?? null };
  }

  assertAdministrator(userId, username) {
    this.assertCaller(userId);
    if (!isReviewAdministrator(username)) {
      throw new ForbiddenException("Administrator access is required.");
    }
  }

  async assertReviewApprover(userId, username, manager) {
    this.assertAdministrator(userId, username);

    if (!(await this.repository.hasActiveReviewApproverRole(username, REVIEW_APPROVER_ROLES, manager))) {
      throw new ForbiddenException("An active review approver role is required.");
    }
  }

  async getReviewApprovalQueue(userId, username, status) {
    await this.assertReviewApprover(userId, username);
    const reviews = await this.repository.findUnpublishedReviews(status);
    return reviews.map(toPendingReviewView);
  }

  async getModeratedReviews(userId, username, scope) {
    await this.assertReviewApprover(userId, username);
    const statuses = {
      "admin-published": ["PUBLISHED"],
      "admin-rejected": ["REJECTED"],
      "admin-all": ["PENDING_APPROVAL", "APPROVED", "PUBLISHED", "REJECTED"],
    };
    return (await this.repository.findModeratedReviews(statuses[scope])).map(toPendingReviewView);
  }

  async flagReview(userId, username, { review_id: reviewId, reason, notes }) {
    await this.assertReviewApprover(userId, username);
    this.assertId(reviewId, "review ID");
    if (!["INAPPROPRIATE_CONTENT", "SUSPICIOUS_REVIEW", "SPAM", "POLICY_VIOLATION", "OTHER"].includes(reason)) {
      throw new BadRequestException("A valid flag reason is required.");
    }
    if (notes != null && (typeof notes !== "string" || notes.length > 2000 || INVALID_TEXT_CONTROLS.test(notes))) {
      throw new BadRequestException("Flag notes must be plain text of at most 2000 characters.");
    }
    const now = this.now();
    const flag = await this.repository.createReviewFlag({
      id: randomUUID(), review_id: reviewId.trim(), flagged_by: userId, reason,
      notes: this.normalizeOptionalText(notes), status: "PENDING", created_at: now, updated_at: now, resolved_by: null,
    });
    await this.notifyAdministrators("REVIEW_FLAGGED", flag.review_id, flag.id);
    return flag;
  }

  async getModerationQueue(userId, username, query) {
    await this.assertReviewApprover(userId, username);
    const { status = "PENDING" } = query;
    if (!["PENDING", "RESOLVED"].includes(status)) throw new BadRequestException("Invalid flag status.");
    if (query.search !== undefined && (typeof query.search !== "string" || query.search.length > 255
      || INVALID_TEXT_CONTROLS.test(query.search))) throw new BadRequestException("Search must be plain text of at most 255 characters.");
    if (query.rating !== undefined && (typeof query.rating !== "string" || !/^[1-5]$/.test(query.rating))) {
      throw new BadRequestException("Rating must be a whole number from 1 to 5.");
    }
    const { limit, offset } = this.parseReviewPagination(query);
    const rows = await this.repository.findReviewFlags({ status, limit: limit + 1, offset,
      search: query.search?.trim() || undefined, rating: query.rating === undefined ? undefined : Number(query.rating) });
    return { flags: rows.slice(0, limit).map(({ review, ...flag }) => ({ ...flag, ...(review ? { review: toPendingReviewView(review) } : {}) })), next_offset: rows.length > limit ? offset + limit : null };
  }

  async resolveReviewFlag(userId, username, flagId) {
    await this.assertReviewApprover(userId, username);
    this.assertId(flagId, "flag ID");
    return this.repository.resolveReviewFlag(flagId.trim(), userId, this.now());
  }

  async approveReview(userId, username, reviewId, version) {
    await this.assertReviewApprover(userId, username);
    if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER) {
      throw new BadRequestException("A valid review update version is required.");
    }
    const review = await this.requireReview(reviewId);
    return this.changePublicationState(review, "PENDING_APPROVAL", "APPROVED", async (_current, manager) => {
      await this.assertReviewApprover(userId, username, manager);
      return true;
    }, version);
  }

  async rejectReview(userId, username, reviewId, version) {
    await this.assertReviewApprover(userId, username);
    if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER) throw new BadRequestException("A valid review update version is required.");
    const review = await this.requireReview(reviewId);
    return this.changePublicationState(review, review.status, "REJECTED", async (_current, manager) => {
      await this.assertReviewApprover(userId, username, manager); return true;
    }, version);
  }
  async notifyGuest(type, reviewId, responseId) {
    try { await this.alerts.afterGuestEvent(type, reviewId, responseId); }
    catch { console.error(JSON.stringify({ event: "REVIEW_GUEST_ALERT_PROCESSING_FAILED", alertType: type, requiresReconciliation: true })); }
  }
  async notifyAdministrators(type, reviewId, flagId) {
    try { await this.alerts.afterAdminEvent(type, reviewId, flagId); }
    catch { console.error(JSON.stringify({ event: "REVIEW_ADMIN_ALERT_PROCESSING_FAILED", alertType: type, requiresReconciliation: true })); }
  }

  async changePublicationState(review, from, to, authorize, version = review.updated_at) {
    if (review.status !== from || review.publication_status !== "UNPUBLISHED") {
      throw new ConflictException("Review cannot transition in its current state.");
    }
    const validate = (current) => {
      if (!GUEST_REVIEW_TYPES.includes(current.review_type)
        || !["UNVERIFIED", "VERIFIED", "VERIFIED_STAY"].includes(current.verification_status)) {
        throw new ConflictException("Review is not eligible for moderation.");
      }
      this.validateReviewPayload({ ...current, overall_rating: Number(current.overall_rating) });
    };
    validate(review);
    if (review.review_type !== GUEST_REVIEW_TYPE || review.verification_status !== "VERIFIED_STAY") {
      this.assertPublicationBooking(await this.repository.findBookingById(review.booking_id), review, this.now());
    }
    const result = await this.repository.publishDraft({ reviewId: review.id,
      expectedUpdatedAt: version, updatedAt: this.now(), from, to, validate, authorize });
    if (!result) throw new ConflictException("Review changed. Reload before continuing.");
    if (to !== "PENDING_APPROVAL") await this.notifyGuest(`REVIEW_${to}`, result.id);
    if (["PENDING_APPROVAL", "APPROVED"].includes(to)) await this.notifyAdministrators(
      to === "PENDING_APPROVAL" ? "REVIEW_PENDING_APPROVAL" : "REVIEW_PENDING_PUBLICATION", result.id);
    if (to === "PUBLISHED") {
      try { await this.alerts.afterPublication(result); }
      catch { console.error(JSON.stringify({ event: "REVIEW_ALERT_PROCESSING_FAILED" })); }
    }
    return toReviewView(result);
  }

  async publishReview(userId, reviewId, username) {
    this.assertCaller(userId);
    const review = await this.requireReview(reviewId);
    if (isPublished(review)) {
      if (!(await this.canPublishReview({ userId, review }))) {
        await this.assertReviewApprover(userId, username);
      }
      return toReviewView(review);
    }

    if (["PENDING_APPROVAL", "APPROVED"].includes(review.status) && await this.canPublishReview({ userId, review })) {
      return toReviewView(review);
    }

    const authorize = async (current, manager) => {
      if (current.status === "APPROVED") {
        await this.assertReviewApprover(userId, username, manager);
        return true;
      }
      return this.canPublishReview({ userId, review: current });
    };
    if (!(await authorize(review))) throw new ForbiddenException("You cannot publish this review.");
    try {
      return await this.changePublicationState(review, review.status === "DRAFT" ? "DRAFT" : "APPROVED",
        review.status === "DRAFT" ? "PENDING_APPROVAL" : "PUBLISHED", authorize);
    } catch (error) {
      if (error.statusCode !== 409) throw error;
      const current = await this.requireReview(review.id);
      if (isPublished(current)) {
        if (!(await this.canPublishReview({ userId, review: current }))) {
          await this.assertReviewApprover(userId, username);
        }
        return toReviewView(current);
      }
      if (["PENDING_APPROVAL", "APPROVED"].includes(current.status)
          && await this.canPublishReview({ userId, review: current })) return toReviewView(current);
      if (!(await authorize(current))) throw new ForbiddenException("You cannot publish this review.");
      if (review.status === "DRAFT" && current.status === "PENDING_APPROVAL"
        && current.publication_status === "UNPUBLISHED") return toReviewView(current);
      throw error;
    }
  }

  assertPublicationBooking(booking, review, now) {
    assertEligibleBooking(booking, review.reviewer_user_id, now);
    if (String(booking.property_id) !== String(review.property_id) || String(booking.hostid) !== String(review.host_id)) {
      throw new ConflictException("The reservation is no longer eligible for publication.");
    }
  }

  async requireReview(reviewId) {
    return requireReview(this.repository, reviewId);
  }

  assertCaller(userId) {
    assertCaller(userId);
  }

  assertId(value, name) {
    assertId(value, name);
  }

  assertObject(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("Request body must be a JSON object.");
  }

  async getActiveCategories(userId) {
    this.assertCaller(userId);
    return this.repository.findActiveCategories(GUEST_REVIEW_TYPE);
  }

  async getBookingReview(userId, bookingId) {
    this.assertCaller(userId);
    this.assertId(bookingId, "booking ID");
    const review = await this.repository.findGuestReviewForBooking(bookingId.trim(), userId);
    return review && review.status !== "DELETED" ? review : null;
  }

  async createReview(callerUserId, reviewData) {
    if (typeof callerUserId !== "string" || !callerUserId.trim()) {
      throw new UnauthorizedException("An authenticated caller is required.");
    }
    const publicReview = this.validateReviewPayload(reviewData);
    const reviewType = reviewData.review_type === undefined ? GUEST_REVIEW_TYPE : reviewData.review_type;
    const domitsPrivateFeedback = this.normalizeDomitsPrivateFeedback(reviewData.domits_private_feedback);

    const bookingId = reviewData.booking_id.trim();
    const booking = await this.repository.findBookingById(bookingId);

    if (!booking) {
      throw new NotFoundException("Reservation not found.");
    }

    if (String(booking.guestid) !== String(callerUserId)) {
      throw new ForbiddenException("You can only review your own reservation.");
    }

    if (String(booking.hostid) === String(callerUserId)) {
      throw new ForbiddenException("You cannot review your own property.");
    }

    const now = this.now();
    const stayError = completedStayError(booking, now);
    if (stayError) throw new BadRequestException(stayError);

    const duplicateKey = { booking_id: bookingId, review_type: reviewType, reviewer_user_id: callerUserId };
    if (await this.repository.findReviewByBookingTypeAndReviewer(duplicateKey)) {
      throw new ConflictException("This reservation already has a review.");
    }
    const categoryRatings = reviewData.category_ratings || {};
    if (Object.keys(categoryRatings).length) {
      const supported = await this.repository.findActiveCategoryKeys(reviewType);
      if (Object.keys(categoryRatings).some((key) => !supported.has(key))) {
        throw new BadRequestException("Unsupported rating category.");
      }
    }

    try {
      return await this.repository.create(
        {
          id: randomUUID(),
          ...duplicateKey,
          property_id: booking.property_id,
          host_id: booking.hostid,
          reviewee_user_id: reviewType === RESERVATION_REVIEW_TYPE ? null : booking.hostid,
          overall_rating: reviewData.overall_rating,
          title: reviewData.title.trim(),
          public_review: publicReview,
          private_feedback: this.normalizeOptionalText(reviewData.private_feedback),
          domits_private_feedback: domitsPrivateFeedback,
          verification_status: "VERIFIED_STAY",
          publication_status: "UNPUBLISHED",
          status: "DRAFT",
          created_at: now,
          updated_at: now,
        },
        categoryRatings
      );
    } catch (error) {
      if (isDuplicateBookingReviewError(error)) {
        throw new ConflictException(
          "This reservation already has a review."
        );
      }

      throw error;
    }
  }

  validateReviewPayload(reviewData) {
    if (!reviewData || typeof reviewData !== "object" || Array.isArray(reviewData)) {
      throw new BadRequestException("Request body must be a review object");
    }
    if (reviewData.review_type !== undefined && !GUEST_REVIEW_TYPES.includes(reviewData.review_type)) {
      throw new BadRequestException("Unsupported review type.");
    }

    if (typeof reviewData.booking_id !== "string") {
      throw new BadRequestException("booking_id must be a string");
    }
    if (!reviewData.booking_id.trim() || reviewData.booking_id.trim().length > 255) {
      throw new BadRequestException("A booking_id of up to 255 characters is required");
    }

    if (!Number.isInteger(reviewData.overall_rating) || reviewData.overall_rating < 1 || reviewData.overall_rating > 5) {
      throw new BadRequestException("Please select an overall experience rating from 1 to 5 stars.");
    }

    if (typeof reviewData.title !== "string" || !reviewData.title.trim() || reviewData.title.trim().length > 120) {
      throw new BadRequestException("A review title of up to 120 characters is required");
    }
    const ratings = reviewData.category_ratings;
    if (ratings !== undefined && (!ratings || typeof ratings !== "object" || Array.isArray(ratings) ||
      Object.values(ratings).some((value) => !Number.isFinite(value) || value < 1 || value > 5))) {
      throw new BadRequestException("category_ratings must contain ratings from 1 to 5");
    }

    if (
      reviewData.private_feedback !== undefined &&
      reviewData.private_feedback !== null &&
      typeof reviewData.private_feedback !== "string"
    ) {
      throw new BadRequestException("private_feedback must be a string");
    }
    return this.normalizePublicReview(reviewData.public_review);
  }

  normalizePublicReview(value) {
    if (value === undefined || value === null) {
      throw new BadRequestException("Please describe your stay before submitting your review.");
    }
    if (typeof value !== "string") throw new BadRequestException("Written review must be plain text.");
    if (INVALID_TEXT_CONTROLS.test(value)) {
      throw new BadRequestException("Please remove unsupported control characters from your review.");
    }
    const text = value.replace(/\r\n?/g, "\n").trim();
    if (text.length < REVIEW_MIN_LENGTH) {
      throw new BadRequestException("Please describe your stay before submitting your review.");
    }
    if (text.length > REVIEW_MAX_LENGTH) {
      throw new BadRequestException(`Your written review must be ${REVIEW_MAX_LENGTH} characters or fewer.`);
    }
    return text;
  }

  normalizeDomitsPrivateFeedback(value) {
    if (value === undefined || value === null) return null;
    if (typeof value !== "string" || INVALID_TEXT_CONTROLS.test(value)) {
      throw new BadRequestException("Domits feedback must contain supported plain text.");
    }
    const text = this.normalizeOptionalText(value.replace(/\r\n?/g, "\n"));
    if (text !== null && text.length > REVIEW_MAX_LENGTH) {
      throw new BadRequestException(`Domits feedback must be ${REVIEW_MAX_LENGTH} characters or fewer.`);
    }
    return text;
  }

  normalizeOptionalText(value) {
    if (!value) return null;

    const text = value.trim();
    return text || null;
  }

  guestHistoryItem(review, timestamp) {
    const deadline = this.editDeadline(review);
    return { id: review.id, property_id: review.property_id, property_name: review.property_name,
      title: review.title, overall_rating: Number(review.overall_rating), public_review: review.public_review,
      created_at: Number(review.created_at), updated_at: Number(review.updated_at), status: review.status,
      publication_status: review.publication_status, verification_status: review.verification_status,
      category_ratings: review.categoryRatings || {},
      response: review.response ? { message: review.response.message, published_at: review.response.publishedAt } : null,
      can_edit: review.status === "DRAFT" && review.publication_status === "UNPUBLISHED"
        && timestamp >= Number(review.created_at) && timestamp < deadline, edit_expires_at: deadline || null,
      ...(review.review_type === RESERVATION_REVIEW_TYPE ? this.reservationHistoryItem(review) : {}) };
  }

  reservationHistoryItem(review) {
    const stay = review.reservation;
    return { review_type: RESERVATION_REVIEW_TYPE, booking_id: review.booking_id,
      reservation: stay ? { arrival_at: stay.arrivaldate, departure_at: stay.departuredate, status: stay.status } : null };
  }

  reviewHistoryType(value) {
    if (value !== undefined && !["GUEST_TO_PROPERTY", RESERVATION_REVIEW_TYPE].includes(value)) {
      throw new BadRequestException("Unsupported review history type.");
    }
    return value === undefined ? {} : { reviewType: value };
  }

  reviewHistoryOffset(offset) {
    const value = offset ?? "0";
    if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value) || Number(value) > 100000) {
      throw new BadRequestException("Invalid review history offset.");
    }
    return Number(value);
  }

  reviewHistoryPage(rows, offset, toItem) {
    return { reviews: rows.slice(0, 10).map(toItem), next_offset: rows.length > 10 ? offset + 10 : null };
  }

  async getManagedReservationHistory(callerUserId, username, query) {
    this.assertCaller(callerUserId);
    if (typeof username !== "string" || !username.trim()) {
      throw new ForbiddenException("A verified property management identity is required.");
    }
    if (Object.keys(query).some((key) => !["scope", "propertyId", "offset", "review_type"].includes(key))
      || (query.review_type !== undefined && query.review_type !== RESERVATION_REVIEW_TYPE)) {
      throw new BadRequestException("Unsupported reservation history parameter.");
    }
    this.assertId(query.propertyId, "property ID");
    const offset = this.reviewHistoryOffset(query.offset);
    const now = this.now();
    const rows = await this.repository.findManagedReservationHistory(username, query.propertyId.trim(), { offset, now });
    return this.reviewHistoryPage(rows, offset, (review) => ({
      ...this.guestHistoryItem(review, now), can_edit: false, edit_expires_at: null,
    }));
  }

  async getGuestReviewHistory(callerUserId, query = {}) {
    if (typeof callerUserId !== "string" || !callerUserId.trim()) throw new UnauthorizedException("A verified guest identity is required.");
    if (Object.keys(query).some((key) => !["scope", "offset", "review_type"].includes(key))) {
      throw new BadRequestException("Unsupported review history parameter.");
    }
    const offset = this.reviewHistoryOffset(query.offset);
    const rows = await this.repository.findGuestReviewHistory(callerUserId, { offset, ...this.reviewHistoryType(query.review_type) });
    const timestamp = this.now();
    return this.reviewHistoryPage(rows, offset, (review) => this.guestHistoryItem(review, timestamp));
  }

  async getGuestReviewDetail(callerUserId, reviewId, reviewType) {
    if (typeof callerUserId !== "string" || !callerUserId.trim()) throw new UnauthorizedException("A verified guest identity is required.");
    if (typeof reviewId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reviewId)) {
      throw new BadRequestException("A valid review ID is required.");
    }
    const reviews = await this.repository.findGuestReviewHistory(callerUserId, { id: reviewId, ...this.reviewHistoryType(reviewType) });
    if (!reviews.length) throw new NotFoundException("Review not found.");
    return this.guestHistoryItem(reviews[0], this.now());
  }

}
