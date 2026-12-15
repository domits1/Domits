jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { DataSource } from "typeorm";
import { Review } from "database/models/Review";
import { Property } from "database/models/Property";
import { Team_Member } from "database/models/Team_Member";
import { Review_Response } from "database/models/Review_Response";
import { ReviewRepository } from "../../functions/ReviewSystem/data/reviewRepository.js";
import { ReviewService } from "../../functions/ReviewSystem/business/service/reviewService.js";
import { Controller } from "../../functions/ReviewSystem/controller/controller.js";
import { attachPublicDetails } from "../../functions/ReviewSystem/data/reviewRepositoryShared.js";
const user = { userId: "host-sub", username: "host-1" };

test.each([
  ["POST", "/reviews/{id}/response", "draft"],
  ["PATCH", "/reviews/{id}/response", "edit"],
  ["POST", "/reviews/{id}/response/publish", "publish"],
])("controller preserves %s %s host response actions", async (httpMethod, resource, action) => {
  const service = { saveHostResponse: jest.fn().mockResolvedValue({ id: "response-1", message: "Thanks" }) };
  const controller = new Controller({ service, authManager: { getUser: jest.fn().mockResolvedValue(user) } });
  const result = await controller.saveHostResponse({ httpMethod, resource,
    pathParameters: { id: "r1" }, body: JSON.stringify({ message: "Thanks" }) });
  expect(result.statusCode).toBe(200);
  expect(JSON.parse(result.body)).toEqual({ response: { id: "response-1", message: "Thanks" } });
  expect(service.saveHostResponse).toHaveBeenCalledWith(user, "r1", { message: "Thanks" }, action);
});
describe("host response", () => {
  let query, responses, repository, service, transaction, parentUpdate;
  beforeEach(async () => {
    const database = new DataSource({ type: "postgres", schema: "main", entities: [Review, Property, Team_Member] });
    await database.buildMetadatas();
    query = database.getRepository(Review).createQueryBuilder("review");
    jest.spyOn(query, "getOne").mockResolvedValue({ id: "r1", updated_at: 1500 });
    responses = { findOne: jest.fn().mockResolvedValue(null), save: jest.fn(async (record) => record), update: jest.fn().mockResolvedValue({ affected: 1 }) };
    parentUpdate = jest.fn().mockResolvedValue({ affected: 1 });
    const manager = { getRepository: (entity) => entity === Review_Response ? responses : { createQueryBuilder: () => query, update: parentUpdate } };
    transaction = jest.fn((work) => work(manager));
    Database.getInstance.mockResolvedValue({ transaction });
    repository = new ReviewRepository();
    service = new ReviewService({ repository, now: () => 1000 });
  });
  test("keeps draft identity when editing and publishing", async () => {
    let stored;
    responses.findOne.mockImplementation(async () => stored);
    responses.save.mockImplementation(async (record) => (stored = record));
    const draft = await service.saveHostResponse(user, "r1", { message: "Initial" }, "draft");
    expect(draft).toMatchObject({ status: "draft", publishedAt: null });
    const edited = await service.saveHostResponse(user, "r1", { message: "Updated" }, "edit");
    expect(edited).toMatchObject({ id: draft.id, status: "draft", publishedAt: null });
    const published = await service.saveHostResponse(user, "r1", { message: "Updated" }, "publish");
    expect(published).toMatchObject({ id: draft.id, status: "published", publishedAt: 1000 });
  });
  test("rejects a stale draft save after another tab publishes", async () => {
    let stored;
    responses.findOne.mockImplementation(async () => stored);
    responses.save.mockImplementation(async record => (stored = record));
    const draft = await service.saveHostResponse(user, "r1", { message: "Draft", expectedUpdatedAt: null }, "draft");
    const published = await service.saveHostResponse(user, "r1", { message: "Public", expectedUpdatedAt: draft.updatedAt }, "publish");
    await expect(service.saveHostResponse(user, "r1", { message: "Private change", expectedUpdatedAt: draft.updatedAt }, "draft"))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(stored).toMatchObject(published);
    expect(responses.save).toHaveBeenCalledTimes(2);
  });
  test("rejects competing edits to the same draft version", async () => {
    let stored;
    responses.findOne.mockImplementation(async () => stored);
    responses.save.mockImplementation(async record => (stored = record));
    const draft = await service.saveHostResponse(user, "r1", { message: "Draft", expectedUpdatedAt: null }, "draft");
    const updated = await service.saveHostResponse(user, "r1", { message: "Tab A", expectedUpdatedAt: draft.updatedAt }, "draft");
    expect(updated.updatedAt).toBeGreaterThan(draft.updatedAt);
    await expect(service.saveHostResponse(user, "r1", { message: "Tab B", expectedUpdatedAt: draft.updatedAt }, "draft"))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(stored.message).toBe("Tab A");
  });
  test("rejects a concurrent parent mutation before saving the response", async () => {
    parentUpdate.mockResolvedValue({ affected: 0 });
    await expect(service.saveHostResponse(user, "r1", { message: "Thanks" }, "draft"))
      .rejects.toMatchObject({ statusCode: 409 });
    expect(responses.save).not.toHaveBeenCalled();
    expect(parentUpdate).toHaveBeenCalledWith(
      { id: "r1", status: "PUBLISHED", publication_status: "PUBLISHED", updated_at: 1500 },
      { updated_at: 1501 });
  });
  test("publishes normalized literal text linked to the trusted actor and review", async () => {
    const saved = await service.saveHostResponse(user, "r1", { message: " <b>Thanks</b>\r\nagain " }, "publish");
    expect(saved).toMatchObject({ status: "published", message: "<b>Thanks</b>\nagain", createdAt: 1000, publishedAt: 1000 });
    expect(responses.save).toHaveBeenCalledWith(expect.objectContaining({ reviewId: "r1", authorId: "host-sub", updatedAt: 1000 }));
    expect(query.getQuery()).toContain('"property"."hostid" = :username OR "member"."id" IS NOT NULL');
    for (const field of ["publication_status", "status", "review_type"]) {
      expect(query.getQuery()).toContain(`"review"."${field}" = :`);
    }
    expect(query.getQuery()).toContain('"review"."verification_status" IN (:...verificationStatuses)');
    expect(query.getParameters()).toMatchObject({ username: "host-1", active: "active", role: "Property Operations Manager",
      reviewId: "r1", propertyStatus: "ACTIVE", status: "PUBLISHED", publicationStatus: "PUBLISHED", verificationStatuses: ["VERIFIED", "VERIFIED_STAY"], reviewType: "GUEST_TO_PROPERTY" });
  });
  test("edits the existing response without changing its original timestamps or ID", async () => {
    responses.findOne.mockResolvedValue({ id: "response-1", status: "published", createdAt: 100, publishedAt: 200 });
    expect(await service.saveHostResponse(user, "r1", { message: "Updated" }, "edit"))
      .toMatchObject({ id: "response-1", createdAt: 100, publishedAt: 200, updatedAt: 1000 });
  });
  test.each(["unrelated host", "inactive membership", "hidden review", "rejected review", "draft review", "private feedback"])(
    "rejects %s when the authorized eligibility query finds no review", async () => {
    query.getOne.mockResolvedValue(null);
    await expect(service.saveHostResponse(user, "r1", { message: "Thanks" }, "publish")).rejects.toMatchObject({ statusCode: 404 });
    expect(responses.save).not.toHaveBeenCalled();
  });
  test("converts the live unique constraint race into a conflict", async () => {
    responses.save.mockRejectedValue({ driverError: { code: "23505", constraint: "review_response_review_unique_main" } });
    await expect(service.saveHostResponse(user, "r1", { message: "Thanks" }, "publish")).rejects.toMatchObject({ statusCode: 409 });
    expect(transaction).toHaveBeenCalledTimes(1);
  });
  test.each(["", " ", null, 42, "x".repeat(501), "bad\u0000text"])("rejects invalid content %j", async (message) => {
    await expect(service.saveHostResponse(user, "r1", { message }, "publish")).rejects.toMatchObject({ statusCode: 400 });
    expect(responses.save).not.toHaveBeenCalled();
  });
  test("rejects spoofed fields and missing host identity", async () => {
    await expect(service.saveHostResponse(user, "r1", { message: "Thanks", authorId: "other" }, "publish")).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.saveHostResponse({}, "r1", { message: "Thanks" }, "publish")).rejects.toMatchObject({ statusCode: 401 });
    expect((await new Controller({ service }).saveHostResponse({ resource: "/reviews/{id}/response", body: "{}" })).statusCode).toBe(401);
  });
  test("saves drafts but does not downgrade a published response", async () => {
    expect(await service.saveHostResponse(user, "r1", { message: "Thanks" }, "draft")).toMatchObject({ status: "draft", publishedAt: null });
    responses.findOne.mockResolvedValue({ status: "published" });
    await expect(service.saveHostResponse(user, "r1", { message: "Thanks" }, "draft")).rejects.toMatchObject({ statusCode: 409 });
  });
  test.each([
    [{ userId: "manager-sub", username: "manager-1" }, "host-sub"],
    [user, "manager-sub"],
  ])("allows an eligible actor %j to delete another author's response (%s)", async (actor, authorId) => {
    // Matching the response by review, rather than author, permits both cross-author cases.
    responses.findOne.mockResolvedValue({ id: "response-1", authorId, status: "published" });
    await service.deleteReviewResponse(actor, "r1");
    expect(query.getQuery()).toContain('"property"."hostid" = :username OR "member"."id" IS NOT NULL');
    expect(query.getQuery()).toContain('"review"."verification_status" IN (:...verificationStatuses)');
    expect(query.getParameters()).toMatchObject({ username: actor.username, active: "active",
      role: "Property Operations Manager", propertyStatus: "ACTIVE", reviewId: "r1" });
    expect(responses.update).toHaveBeenCalledWith(
      { reviewId: "r1", deletedAt: expect.anything() },
      { status: "deleted", deletedAt: 1000, updatedAt: 1000 });
    expect(responses.update.mock.calls[0][0]).not.toHaveProperty("authorId");
  });
  test("delete controller forwards the full trusted identity", async () => {
    const controller = new Controller({ service, authManager: { getUser: async () => user } });
    const result = await controller.deleteReviewResponse({ pathParameters: { id: "r1" } });
    expect(result.statusCode).toBe(204);
    expect(query.getParameters().username).toBe(user.username);
  });
  test.each(["unrelated actor", "inactive manager", "ineligible review"])("denies deletion for %s", async () => {
    query.getOne.mockResolvedValue(null);
    await expect(service.deleteReviewResponse(user, "r1")).rejects.toMatchObject({ statusCode: 404 });
    expect(responses.update).not.toHaveBeenCalled();
  });
  test("reports missing or already deleted responses", async () => {
    responses.update.mockResolvedValue({ affected: 0 });
    await expect(service.deleteReviewResponse(user, "r1")).rejects.toMatchObject({ statusCode: 404 });
  });
  test("validates deletion identity and review ID before storage access", async () => {
    for (const actor of [{}, { userId: "sub" }, { username: "host" }]) {
      await expect(service.deleteReviewResponse(actor, "r1")).rejects.toMatchObject({ statusCode: 401 });
    }
    for (const id of ["", " ", null, "x".repeat(256)]) {
      await expect(service.deleteReviewResponse(user, id)).rejects.toMatchObject({ statusCode: 400 });
    }
    expect(transaction).not.toHaveBeenCalled();
  });
  test.each(["save", "delete"])("retries a DSQL conflict during %s", async (operation) => {
    const mutation = operation === "save" ? responses.save : responses.update;
    mutation.mockRejectedValueOnce({ driverError: { code: "40001" } });
    if (operation === "save") await service.saveHostResponse(user, "r1", { message: "Thanks" }, "publish");
    else await service.deleteReviewResponse(user, "r1");
    expect(transaction).toHaveBeenCalledTimes(2);
    expect(query.getOne).toHaveBeenCalledTimes(2);
  });
  test.each(["save", "delete"])("bounds DSQL retries during %s", async (operation) => {
    const mutation = operation === "save" ? responses.save : responses.update;
    mutation.mockRejectedValue({ driverError: { code: "40001" } });
    const work = operation === "save" ? service.saveHostResponse(user, "r1", { message: "Thanks" }, "publish")
      : service.deleteReviewResponse(user, "r1");
    await expect(work).rejects.toMatchObject({ driverError: { code: "40001" } });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

});

test.each([false, true])("draft retrieval requires explicit host scope: %s", async (includeDrafts) => {
  const find = jest.fn().mockResolvedValue([]);
  await attachPublicDetails({ getRepository: () => ({ find }) }, [{ id: "r1" }], includeDrafts);
  const filter = find.mock.calls[1][0].where.status;
  if (includeDrafts) expect(filter.value).toEqual(["draft", "published"]);
  else expect(filter).toBe("published");
});
