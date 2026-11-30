jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { DataSource } from "typeorm";
import { Review } from "database/models/Review";
import { Booking } from "database/models/Booking";
import { Review_Rating } from "database/models/Review_Rating";
import { Review_Category } from "database/models/Review_Category";
import { ReviewRepository } from "../../functions/ReviewSystem/data/reviewRepository.js";
import { ReviewService } from "../../functions/ReviewSystem/business/service/reviewService.js";
import { Controller } from "../../functions/ReviewSystem/controller/controller.js";

describe("published stay-experience queries", () => {
  let database, queries, rows, summary, averages;
  const now = 1800000000000;
  const retrieve = (bookingId = "booking", options = {}) => new ReviewRepository()
    .getExperienceReviewPage(bookingId, { limit: 2, offset: 0, now, ...options });
  beforeAll(async () => {
    database = new DataSource({ type: "postgres", schema: "main", entities: [Review, Booking, Review_Rating, Review_Category] });
    await database.buildMetadatas();
  });
  beforeEach(() => {
    queries = [];
    summary = { score: "4.5", count: "1" };
    averages = [{ key: "experience_quality", score: "5" }];
    rows = [{ id: "r1", overall_rating: 4.5, title: "Stay", public_review: "Helpful service", created_at: 10,
      private_feedback: "secret", reviewer_user_id: "guest", publication_status: "PUBLISHED", status: "PUBLISHED" }];
    const build = database.getRepository(Review).createQueryBuilder.bind(database.getRepository(Review));
    jest.spyOn(database, "getRepository").mockImplementation(() => ({ createQueryBuilder: () => {
      const query = build("review"), index = queries.length;
      queries.push(query);
      jest.spyOn(query, "getRawOne").mockImplementation(async () => summary);
      jest.spyOn(query, "getRawMany").mockImplementation(async () => index === 1 ? averages
        : [{ review_id: "r1", key: "experience_quality", rating: "5" }]);
      jest.spyOn(query, "getMany").mockImplementation(async () => rows);
      return query;
    } }));
    Database.getInstance.mockResolvedValue(database);
  });
  afterEach(() => jest.restoreAllMocks());

  it("aggregates eligible reviews and categories over the full subject, without pagination on averages", async () => {
    expect(await retrieve()).toEqual({ booking_id: "booking", overall_score: 4.5, review_count: 1, next_offset: null,
      category_ratings: { experience_quality: 5, service: null, communication: null, value: null },
      reviews: [{ id: "r1", overall_rating: 4.5, title: "Stay", public_review: "Helpful service", created_at: 10,
        category_ratings: { experience_quality: 5 } }] });
    expect(queries[0].getQuery()).toContain('AVG("review"."overall_rating")');
    expect(queries[0].getQuery()).toContain("COUNT(*)");
    expect(queries[0].getQuery()).not.toContain("review_rating");
    expect(queries[1].getQuery()).toContain('AVG("rating"."rating")');
    for (const query of queries.slice(0, 2)) {
      expect(query.expressionMap.limit).toBeUndefined();
      expect(query.expressionMap.offset).toBeUndefined();
    }
  });
  it("isolates the exact booking and type, requiring publication, verification and matching eligible participation", async () => {
    await retrieve("another-booking");
    expect(queries).toHaveLength(4);
    for (const query of queries) {
      expect(query.getParameters()).toMatchObject({ bookingId: "another-booking", reviewType: "GUEST_TO_EXPERIENCE",
        status: "PUBLISHED", publicationStatus: "PUBLISHED", verified: "VERIFIED_STAY",
        stayStatuses: ["paid", "confirmed"], stayNow: now });
      const sql = query.getQuery().replaceAll('"', '');
      for (const clause of ["review.booking_id = :bookingId", "review.status = :status",
        "review.publication_status = :publicationStatus", "review.verification_status = :verified",
        "stay.id = review.booking_id", "stay.guestid = review.reviewer_user_id", "stay.hostid = review.host_id",
        "stay.property_id = review.property_id", "stay.guestid <> stay.hostid", "stay.departuredate <= :stayNow"]) {
        expect(sql).toContain(clause);
      }
      expect(query.getQueryAndParameters()[1]).not.toEqual(expect.arrayContaining(["GUEST_TO_PROPERTY"]));
      expect(query.getQueryAndParameters()[1]).not.toEqual(expect.arrayContaining(["GUEST_TO_HOST"]));
    }
    for (const query of [queries[1], queries[3]]) {
      expect(query.getParameters()).toMatchObject({ active: true, categoryType: "GUEST_TO_EXPERIENCE",
        configuredCategories: ["experience_quality", "service", "communication", "value"] });
      expect(query.getQuery()).toContain('"rating"."rating" BETWEEN 1 AND 5');
    }
  });
  it("selects only public review fields and excludes private and internal state from output", async () => {
    const result = await retrieve();
    expect(queries[2].getQuery().split(" FROM ")[0]).not.toMatch(/private_feedback|reviewer_user_id|publication_status|verification_status/);
    expect(JSON.stringify(result)).not.toMatch(/secret|private_feedback|reviewer_user_id|publication_status|verification_status/);
  });
  it("uses stable recent-first sorting and a bounded page with a continuation offset", async () => {
    rows = [3, 2, 1].map(id => ({ ...rows[0], id: `r${id}` }));
    expect((await retrieve("booking", { offset: 4 })).next_offset).toBe(6);
    expect(queries[2].expressionMap).toMatchObject({ offset: 4, limit: 3,
      orderBys: { "review.created_at": "DESC", "review.id": "DESC" } });
  });
  it("returns empty reviews, zero count and null averages without loading page ratings", async () => {
    rows = []; averages = []; summary = { score: null, count: "0" };
    expect(await retrieve()).toEqual({ booking_id: "booking", overall_score: null, review_count: 0,
      category_ratings: { experience_quality: null, service: null, communication: null, value: null },
      reviews: [], next_offset: null });
    expect(queries).toHaveLength(3);
  });
});

describe("experience read scope and private feedback authorization", () => {
  let repository, controller;
  const request = query => ({ queryStringParameters: { scope: "experience-public", bookingId: "booking", ...query } });
  beforeEach(() => {
    repository = { getExperienceReviewPage: jest.fn().mockResolvedValue({ reviews: [] }),
      findById: jest.fn().mockResolvedValue({ id: "review", review_type: "GUEST_TO_EXPERIENCE", host_id: "provider",
        reviewer_user_id: "guest", status: "PUBLISHED", private_feedback: "private note" }) };
    controller = new Controller({ service: new ReviewService({ repository, now: () => 123 }) });
  });
  it("serves the public scope anonymously through the existing controller", async () => {
    expect((await controller.getReviews(request({ limit: "5", offset: "10" }))).statusCode).toBe(200);
    expect(repository.getExperienceReviewPage).toHaveBeenCalledWith("booking", { limit: 5, offset: 10, now: 123 });
  });
  it.each([{ bookingId: "" }, { bookingId: "x".repeat(256) }, { bookingId: [] }, { propertyId: "other" },
    { hostId: "other" }, { reviewId: "r" }, { sort: "highest" }, { limit: "101" }, { limit: "0" },
    { offset: "100001" }, { offset: "-1" }, { offset: "1.5" }])("rejects invalid filters/pagination: %o", async query => {
    expect((await controller.getReviews(request(query))).statusCode).toBe(400);
    expect(repository.getExperienceReviewPage).not.toHaveBeenCalled();
  });
  it("rejects ambiguous repeated identity parameters", async () => {
    expect((await controller.getReviews({ ...request(), multiValueQueryStringParameters: {
      bookingId: ["booking", "other"],
    } })).statusCode).toBe(400);
    expect(repository.getExperienceReviewPage).not.toHaveBeenCalled();
  });
  it.each([["provider", 200], ["other-provider", 403], [undefined, 401]])(
    "authorizes private feedback for provider %s", async (caller, status) => {
      const response = await controller.getPrivateFeedback({ pathParameters: { id: "review" },
        requestContext: caller ? { authorizer: { claims: { sub: caller } } } : undefined });
      expect(response.statusCode).toBe(status);
      if (status === 200) expect(JSON.parse(response.body)).toEqual({ review_id: "review", private_feedback: "private note" });
      else expect(response.body).not.toContain("private note");
    });
});
