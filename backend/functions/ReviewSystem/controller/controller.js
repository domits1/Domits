import { AuthManager } from "../auth/authManager.js";
import { canReadDomitsFeedbackAsStaff } from "../auth/domitsFeedbackAccess.js";
import { RESERVATION_REVIEW_TYPE } from "../business/model/reviewRules.js";
import { ReviewService } from "../business/service/reviewService.js";
import { ReviewAlertService } from "../business/service/reviewAlertService.js";
import { BadRequestException } from "../util/exception/badRequestException.js";
import { UnauthorizedException } from "../util/exception/unauthorizedException.js";
import responseHeaders from "../util/constant/responseHeader.json" with { type: "json" };

const parseBody = (event) => {
  let parsed;
  try {
    if (typeof event.body !== "string" || !event.body.trim()) throw new Error("Missing request body");
    const body = event.isBase64Encoded === true ? Buffer.from(event.body, "base64").toString("utf8") : event.body;
    parsed = JSON.parse(body);
  } catch {
    throw new BadRequestException("Request body must be valid JSON");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new BadRequestException("Request body must be a review object");
  }
  return parsed;
};

export class Controller {
  async saveHostResponse(event) {
    return this.executeAuthenticated(event, async (userId, user) => {
      let action = "draft";
      if (event.resource.endsWith("/publish")) action = "publish";
      else if (event.httpMethod === "PATCH") action = "edit";
      const response = await this.service.saveHostResponse(user,
        this.getPathParameter(event, "id"), parseBody(event), action);
      return this.jsonResponse(200, { response });
    });
  }
  constructor({ service = new ReviewService(), authManager = new AuthManager(), alertService = new ReviewAlertService() } = {}) {
    this.service = service;
    this.authManager = authManager;
    this.alertService = alertService;
  }

  async manageReviewAlerts(event) {
    return this.executeAuthenticated(event, async recipient => {
      if (event.body && Object.keys(parseBody(event)).length) throw new BadRequestException("Alert requests do not accept body fields.");
      if (event.multiValueQueryStringParameters && Object.values(event.multiValueQueryStringParameters).some(values => values.length !== 1)) {
        throw new BadRequestException("Repeated query parameters are not supported.");
      }
      const query = event.queryStringParameters ?? {};
      let result;
      if (event.httpMethod === "GET") result = await this.alertService.list(recipient, query);
      else {
        if (Object.keys(query).length) throw new BadRequestException("Alert updates do not accept query parameters.");
        result = await this.alertService.update(recipient, event.pathParameters?.id,
          event.resource.endsWith("/dismiss") ? "dismiss" : "read");
      }
      return this.moderationResponse(200, result);
    });
  }

  async getPublicReviews(event) {
    try {
      const { offset = "0", ...filters } = event.queryStringParameters ?? {};
      return this.jsonResponse(200, await this.service.getPublicReviews(
        this.getPathParameter(event, "propertyId"), offset, filters));
    } catch (error) {
      return this.handleError(error);
    }
  }

  jsonResponse(statusCode, result) {
    return { statusCode, headers: responseHeaders, body: JSON.stringify(result) };
  }

  getPathParameter(event, name) {
    const value = event.pathParameters?.[name];
    if (typeof value !== "string" || !value.trim() || value.trim().length > 255) {
      throw new BadRequestException(`A valid ${name} path parameter is required.`);
    }
    return value.trim();
  }

  async executeAuthenticated(event, callback) {
    try {
      const user = await this.authManager.getUser(event);
      if (typeof user?.userId !== "string" || !user.userId.trim()) {
        throw new UnauthorizedException("Verified authorization context is required.");
      }
      return await callback(user.userId, user);
    } catch (error) {
      return this.handleError(error);
    }
  }

  async createReview(event) {
    if (event.queryStringParameters?.scope === "moderation") {
      return this.executeAuthenticated(event, async (userId, user) =>
        this.moderationResponse(201, await this.service.flagReview(userId, user.username, parseBody(event))));
    }
    return this.executeAuthenticated(event, async (userId) =>
      this.jsonResponse(201, await this.service.createReview(userId, parseBody(event))));
  }

  // Fetch the caller's review list for the selected scope.
  // This lets the profile and dashboard view show written or received reviews without duplicating business logic.
  async manageReviewSchedule(event) {
    return this.executeAuthenticated(event, async userId => {
      const query = event.queryStringParameters ?? {};
      if (event.pathParameters?.id !== undefined ||
          Object.keys(query).some(key => !["scope", "propertyId"].includes(key))) throw new BadRequestException("Unexpected scheduling parameter.");
      return this.jsonResponse(200, await this.service.reviewSchedule(userId, query.propertyId,
        event.httpMethod === "PATCH" ? parseBody(event) : undefined));
    });
  }

  async getReviews(event) {
    if (event.queryStringParameters?.scope === "experience-public") {
      try {
        if (event.multiValueQueryStringParameters &&
          Object.values(event.multiValueQueryStringParameters).some(values => values.length !== 1)) {
          throw new BadRequestException("Repeated query parameters are not supported.");
        }
        return this.jsonResponse(200, await this.service.getExperienceReviews(event.queryStringParameters));
      } catch (error) { return this.handleError(error); }
    }
    if (event.queryStringParameters?.scope === "host-public") {
      try { return this.jsonResponse(200, await this.service.getHostReviews(null, event.queryStringParameters)); }
      catch (error) { return this.handleError(error); }
    }
    if (event.queryStringParameters?.scope === "property-review-schedule") return this.manageReviewSchedule(event);
    return this.executeAuthenticated(event, async (userId, user) => {
      const query = event.queryStringParameters ?? {};
      if (query.scope === "reservation-history") {
        return this.moderationResponse(200, await this.service.getManagedReservationHistory(userId, user.username, query));
      }
      if (query.scope === "moderation") {
        return this.moderationResponse(200, await this.service.getModerationQueue(userId, user.username, query));
      }
      const propertyScope = ["property-score", "property-categories", "property-performance", "property-trends"].includes(query.scope);
      if (propertyScope && (query.reviewId !== undefined || event.pathParameters?.id !== undefined)) {
        throw new BadRequestException("Property aggregate and individual review requests cannot be combined.");
      }
      let result;
      if (query.scope === "host-dashboard") {
        result = await this.service.getHostReviews(userId, query);
      } else if (query.reviewId !== undefined && query.view !== undefined) {
        if (query.view !== "history" || Object.keys(query).some((key) => !["reviewId", "view", "review_type"].includes(key))) {
          throw new BadRequestException("Unsupported review detail parameter.");
        }
        result = query.review_type === undefined ? await this.service.getGuestReviewDetail(userId, query.reviewId)
          : await this.service.getGuestReviewDetail(userId, query.reviewId, query.review_type);
      } else if (query.scope === "guest-history") {
        result = await this.service.getGuestReviewHistory(userId, query);
      } else if (query.scope === "pending-approval" || query.scope === "approved") {
        const status = query.scope === "approved" ? "APPROVED" : "PENDING_APPROVAL";
        result = await this.service.getReviewApprovalQueue(userId, user.username, status);
      } else if (["admin-published", "admin-rejected", "admin-all"].includes(query.scope)) {
        result = await this.service.getModeratedReviews(userId, user.username, query.scope);
      } else if (query.scope === "respondable") {
        result = await this.service.getResponseEligibleReviews(user.username);
      } else if (query.scope === "property-trends") {
        result = await this.service.getPropertyRatingTrends(userId, query);
      } else if (query.scope === "property-categories") {
        result = await this.service.getPropertyCategoryRatings(userId, query.propertyId);
      } else if (query.scope === "property-score") {
        result = await this.service.getPropertyReviewScore(userId, query.propertyId);
      } else if (query.scope === "property-performance") {
        result = await this.service.getPropertyReviewPerformance(userId, query.propertyId, query);
      } else if (query.reviewId !== undefined) {
        result = await this.service.getEditableReview(userId, query.reviewId);
      } else {
        result = await this.service.getReviews(userId, query.scope ?? "written");
      }
      return query.review_type === RESERVATION_REVIEW_TYPE ? this.moderationResponse(200, result) : this.jsonResponse(200, result);
    });
  }

  async getReviewById(event) {
    if (event.queryStringParameters?.view !== undefined) {
      return this.getReviews({ ...event, queryStringParameters: {
        ...event.queryStringParameters, reviewId: event.pathParameters?.id,
      } });
    }
    return this.executeAuthenticated(event, async (userId) =>
      this.jsonResponse(200, await this.service.getReviewById(userId, this.getPathParameter(event, "id"))));
  }

  async updateReview(event) {
    if (event.queryStringParameters?.action === "reject") return this.executeAuthenticated(event, async (userId, user) => {
      const body = parseBody(event);
      if (Object.keys(body).some(key => key !== "updated_at")) throw new BadRequestException("Only updated_at is accepted for rejection.");
      return this.moderationResponse(200, await this.service.rejectReview(userId, user.username,
        this.getPathParameter(event, "id"), body.updated_at));
    });
    if (event.queryStringParameters?.scope === "property-review-schedule") return this.manageReviewSchedule(event);
    if (event.resource === "/reviews" && event.queryStringParameters?.scope === "moderation") {
      return this.executeAuthenticated(event, async (userId, user) =>
        this.moderationResponse(200, await this.service.resolveReviewFlag(userId, user.username, parseBody(event).flag_id)));
    }
    return this.executeAuthenticated(event, async (userId) => {
      const pathId = event.pathParameters?.id;
      const queryId = event.queryStringParameters?.reviewId;
      if (pathId !== undefined && queryId !== undefined && pathId !== queryId) {
        throw new BadRequestException("Conflicting review IDs.");
      }
      const data = parseBody(event);
      if (queryId !== undefined || Object.hasOwn(data, "updated_at")) {
        const reviewId = queryId ?? this.getPathParameter(event, "id");
        return this.jsonResponse(200, await this.service.updateEditableReview(userId, reviewId, data));
      }
      return this.jsonResponse(200, await this.service.updateReview(userId, this.getPathParameter(event, "id"), data));
    });
  }

  moderationResponse(status, result) {
    const response = this.jsonResponse(status, result);
    return { ...response, headers: { ...response.headers, "Cache-Control": "no-store" } };
  }

  async getPropertyReviews(event) {
    try {
      return this.jsonResponse(200, await this.service.getPublicPropertyReviews(
        this.getPathParameter(event, "propertyId"), event.queryStringParameters ?? {}));
    } catch (error) {
      return this.handleError(error);
    }
  }

  async getPrivateFeedback(event) {
    return this.executeAuthenticated(event, async (userId) =>
      this.jsonResponse(200, await this.service.getPrivateFeedback(userId, this.getPathParameter(event, "id"))));
  }

  async getDomitsPrivateFeedback(event) {
    return this.executeAuthenticated(event, async (userId) => this.jsonResponse(200,
      await this.service.getDomitsPrivateFeedback(userId, this.getPathParameter(event, "id"), {
        isAuthorizedStaff: canReadDomitsFeedbackAsStaff(event),
      })));
  }

  async deleteReviewResponse(event) {
    return this.executeAuthenticated(event, async (userId, user) => {
      await this.service.deleteReviewResponse(user, this.getPathParameter(event, "id"));
      return { statusCode: 204, headers: responseHeaders, body: "" };
    });
  }

  async approveReview(event) {
    return this.executeAuthenticated(event, async (userId, user) => {
      const body = parseBody(event);
      if (Object.keys(body).some((key) => key !== "updated_at")) throw new BadRequestException("Only the update version is allowed.");
      return this.jsonResponse(200, await this.service.approveReview(userId, user.username,
        this.getPathParameter(event, "id"), body.updated_at));
    });
  }

  async publishReview(event) {
    return this.executeAuthenticated(event, async (userId, user) =>
      this.jsonResponse(200, await this.service.publishReview(userId, this.getPathParameter(event, "id"), user.username)));
  }

  async deleteReview(event) {
    return this.executeAuthenticated(event, async (userId) => {
      const reviewId = event.pathParameters?.id ?? event.pathParameters?.reviewId ?? event.queryStringParameters?.reviewId;
      await this.service.deleteReview(userId, reviewId);
      return { statusCode: 204, headers: responseHeaders, body: "" };
    });
  }

  async manageReviews(event) {
    if (event.httpMethod === "GET") return event.pathParameters?.id !== undefined
      ? this.getReviewById(event) : this.getReviews(event);
    if (event.httpMethod === "PATCH") return this.updateReview(event);
    if (event.httpMethod === "DELETE") return this.deleteReview(event);
    return this.jsonResponse(405, { message: "Method not supported." });
  }

  // Retain compatibility with direct callers of the public property review method.
  async getPublicPropertyReviews(event) {
    return this.getPropertyReviews(event);
  }

  handleError(error) {
    const statusCode = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode <= 599
      ? error.statusCode : 500;
    if (statusCode >= 500) console.error("ReviewSystem request failed:", error);
    return this.jsonResponse(statusCode, {
      message: statusCode >= 500 ? "Something went wrong, please contact support." : error?.message || "Request failed",
    });
  }
}
