jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
jest.mock("../../functions/ReviewSystem/data/reviewRepositoryShared.js", () => ({
  ...jest.requireActual("../../functions/ReviewSystem/data/reviewRepositoryShared.js"), runTransaction: jest.fn(),
}));
import { ReviewAlertProcessingService } from "../../functions/ReviewSystem/business/service/reviewAlertProcessingService.js";
import { ReviewAlertNotificationService } from "../../functions/ReviewSystem/business/service/reviewAlertNotificationService.js";
import { ReviewService } from "../../functions/ReviewSystem/business/service/reviewService.js";
import { ReviewRepository } from "../../functions/ReviewSystem/data/reviewRepository.js";
import { runTransaction } from "../../functions/ReviewSystem/data/reviewRepositoryShared.js";
import { Review } from "database/models/Review";
import { Review_Alert_Work } from "database/models/Review_Alert_Work";
import { handler } from "../../functions/ReviewSystem/index.js";
import Database from "database";
import { ReviewAlertWorkRepository } from "../../functions/ReviewSystem/data/reviewAlertWorkRepository.js";
import { CreateReviewAlertWork20261115 } from "../../ORM/migrations/20261115_create_review_alert_work.js";
const now = 1800000000000, publishedAt = now - 72 * 3600000;
const review = { id: "r1", property_id: "p1", host_id: "h1", review_type: "GUEST_TO_PROPERTY",
  overall_rating: 2, status: "PUBLISHED", publication_status: "PUBLISHED" };
const job = phase => ({ id: "r1", version: 0, payload: JSON.stringify({ reviewId: "r1", publishedAt, phase }) });
let repository, delivery, service, sent;
beforeEach(() => {
  process.env.REVIEW_DECLINE_THRESHOLD = "0.5"; process.env.REVIEW_TREND_MIN_REVIEWS = "3";
  sent = [];
  repository = { context: jest.fn().mockResolvedValue({ review, responses: [] }), advance: jest.fn(),
    prune: jest.fn(), seed: jest.fn(), due: jest.fn().mockResolvedValue([]),
    nextHost: jest.fn().mockResolvedValue("h1"), trend: jest.fn().mockResolvedValue([]) };
  delivery = { deliver: jest.fn(async (event, { isEligible }) => {
    if (await isEligible()) { sent.push(event); return [{ status: "SENT" }]; }
    return [{ status: "INELIGIBLE" }];
  }) };
  service = new ReviewAlertProcessingService({ repository, delivery, now: () => now });
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { delete process.env.REVIEW_DECLINE_THRESHOLD; delete process.env.REVIEW_TREND_MIN_REVIEWS;
  delete process.env.REVIEW_RESPONSE_OVERDUE_HOURS; jest.restoreAllMocks(); });

test.each([1, 2, 3, 5])("publication creates appropriate alerts for rating %s", async overall_rating => {
  repository.context.mockResolvedValue({ review: { ...review, overall_rating }, responses: [] });
  await service.process(job("publication"));
  expect(sent.map(event => event.type)).toEqual(overall_rating <= 2 ? ["NEW_REVIEW", "LOW_RATING"] : ["NEW_REVIEW"]);
  expect(sent[0]).toMatchObject({ eventTimestamp: publishedAt, overallRating: overall_rating });
});
test.each(["DRAFT", "REJECTED", "DELETED", "PENDING_APPROVAL", "APPROVED"])("does not alert for %s", async status => {
  repository.context.mockResolvedValue({ review: { ...review, status }, responses: [] });
  await service.process(job("publication")); expect(sent).toEqual([]);
});
test("overdue defaults to 72h and ignores drafts/deleted replies but honors published replies", async () => {
  await service.process(job("overdue")); expect(sent.map(event => event.type)).toEqual(["RESPONSE_OVERDUE"]);
  for (const response of [{ status: "draft" }, { status: "published", deletedAt: now }, { status: "published" }]) {
    sent = []; repository.context.mockResolvedValue({ review, responses: [{ reviewId: "r1", authorRole: "host", publishedAt: now - 1, ...response }] });
    await service.process(job("overdue")); expect(sent.length).toBe(response.status === "published" && !response.deletedAt ? 0 : 1);
  }
  process.env.REVIEW_RESPONSE_OVERDUE_HOURS = "96"; sent = [];
  repository.context.mockResolvedValue({ review, responses: [] }); await service.process(job("overdue")); expect(sent).toEqual([]);
  expect(repository.advance).toHaveBeenLastCalledWith(expect.anything(), expect.anything(), publishedAt + 96 * 3600000);
});
test("rechecks replies immediately before persistence", async () => {
  repository.context.mockResolvedValueOnce({ review, responses: [] }).mockResolvedValue({ review, responses: [
    { reviewId: "r1", authorRole: "host", status: "published", publishedAt: now, deletedAt: null },
  ] });
  await service.process(job("overdue")); expect(sent).toEqual([]);
});
test("replays and concurrent executions use the real delivery email claim", async () => {
  const keys = new Set(), claims = new Set(), invoke = jest.fn(async () => [{ Attributes: [{ Name: "email", Value: "h@example.com" }] }]);
  service.delivery = new ReviewAlertNotificationService({ recipients: { resolve: async () => [{ userId: "h1", role: "owner" }] },
    repository: { createAlertIfMissing: async row => { if (keys.has(row.event_key)) return false; keys.add(row.event_key); return true; },
      claimEmailForAlert: async (_recipient, key) => { if (!keys.has(key) || claims.has(key)) return false; claims.add(key); return true; } },
    preferences: { findByUserId: async () => null }, notifier: { invoke } });
  await Promise.all([service.process(job("publication")), service.process(job("publication"))]);
  await service.process(job("publication")); expect(keys.size).toBe(2);
  expect(invoke.mock.calls.filter(([name]) => name === "EmailNotificationService")).toHaveLength(2);
});
test("decline scan reuses policy, stable windows and rechecks the property", async () => {
  const trend = { property_id: "p1", trend_status: "DECLINING", previous_average_rating: 4, current_average_rating: 3 };
  repository.trend.mockResolvedValue([trend]);
  await service.process({ id: "trend", version: 0, payload: JSON.stringify({ end: now, afterHost: "" }) });
  expect(sent[0]).toMatchObject({ type: "DECLINING_RATING", previousRating: 4, currentRating: 3 });
  expect(repository.trend).toHaveBeenCalledWith("h1", expect.objectContaining({ threshold: 0.5, minimumReviews: 3, propertyId: "p1", offset: 0 }));
  sent = []; repository.trend.mockResolvedValue([{ ...trend, trend_status: "STABLE" }]);
  await service.process({ id: "trend", version: 0, payload: JSON.stringify({ end: now, afterHost: "" }) }); expect(sent).toEqual([]);
});
test("failures preserve durable work and publication success", async () => {
  delivery.deliver.mockRejectedValue(new Error("timeout")); await service.process(job("publication"));
  expect(repository.advance).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ phase: "publication" }), now + 60000);
  const published = { ...review, updated_at: now };
  const reviews = new ReviewService({ repository: { findBookingById: async () => ({}) , publishDraft: async () => published } });
  jest.spyOn(reviews, "assertPublicationBooking").mockImplementation(() => {});
  jest.spyOn(reviews, "validateReviewPayload").mockImplementation(() => {});
  await expect(reviews.changePublicationState({ ...review, status: "APPROVED", publication_status: "UNPUBLISHED", verification_status: "VERIFIED" }, "APPROVED", "PUBLISHED", async () => true)).resolves.toMatchObject({ status: "PUBLISHED" });
});
test.each(["publication", "overdue"])("persisted %s failures back off and exhaust the phase", async phase => {
  let work = job(phase);
  delivery.deliver.mockResolvedValue([{ status: "FAILED" }]);
  repository.advance.mockImplementation(async (previous, payload, due_at) => {
    work = { ...previous, version: previous.version + 1, payload: JSON.stringify(payload), due_at };
    return { affected: 1 };
  });
  for (const [index, delay] of [60_000, 300_000, 1_800_000].entries()) {
    await service.process(work);
    expect(JSON.parse(work.payload)).toMatchObject({ phase, attempts: index + 1 });
    expect(work.due_at).toBe(now + delay);
  }
  await service.process(work);
  expect(work.due_at).toBe(phase === "publication" ? now + 1 : null);
  expect(JSON.parse(work.payload)).toEqual({ reviewId: "r1", publishedAt, phase: "overdue",
    ...(phase === "overdue" ? { attempts: 4 } : {}) });
  expect(JSON.parse(console.error.mock.calls.at(-1)[0])).toMatchObject({
    event: "REVIEW_ALERT_WORK_EXHAUSTED", workId: work.id, attempts: 4, requiresReconciliation: true,
  });
});

test.each(["publication", "overdue"])("scheduled %s work retries when a recipient gains an email address", async phase => {
  const pending = new Map();
  let email;
  const invoke = jest.fn(async () => [{ Attributes: email ? [{ Name: "email", Value: email }] : [] }]);
  service.delivery = new ReviewAlertNotificationService({
    recipients: { resolve: async () => [{ userId: "h1", role: "owner" }] },
    repository: {
      createAlertIfMissing: async row => {
        if (!pending.has(row.event_key)) pending.set(row.event_key, row.email_pending);
      },
      claimEmailForAlert: async (_, key) => {
        if (!pending.get(key)) return false;
        pending.set(key, false);
        return true;
      },
    },
    preferences: { findByUserId: async () => null }, notifier: { invoke },
  });
  const work = job(phase);
  await service.process(work);
  const expectedEmails = phase === "publication" ? 2 : 1;
  expect([...pending.values()]).toEqual(Array(expectedEmails).fill(true));
  expect(invoke.mock.calls.every(([name]) => name === "GetUserInfo")).toBe(true);
  const [, retry, dueAt] = repository.advance.mock.lastCall;
  expect(retry).toMatchObject({ phase, attempts: 1 });
  expect(dueAt).toBe(now + 60_000);

  email = "h@example.com";
  service.now = () => dueAt;
  repository.due.mockResolvedValue([{ ...work, version: 1, payload: JSON.stringify(retry) }]);
  await service.run();
  expect(invoke.mock.calls.filter(([name]) => name === "EmailNotificationService")).toHaveLength(expectedEmails);
  expect([...pending.values()]).toEqual(Array(expectedEmails).fill(false));
  expect(repository.advance.mock.lastCall[2]).toBe(phase === "publication" ? dueAt + 1 : null);
});

test("no recipients completes publication and resets the retry budget for overdue alerts", async () => {
  const work = job("publication");
  work.payload = JSON.stringify({ ...JSON.parse(work.payload), attempts: 2 });
  delivery.deliver.mockResolvedValue([]);
  await service.process(work);
  expect(repository.advance).toHaveBeenCalledWith(
    work, { reviewId: "r1", publishedAt, phase: "overdue" }, now + 1,
  );
  expect(console.error).not.toHaveBeenCalled();
});

test("publication writes durable work inside the same transaction, after the conditional update", async () => {
  const draft = { ...review, status: "APPROVED", publication_status: "UNPUBLISHED", updated_at: now - 1 };
  const reviews = { findOne: async () => draft, update: jest.fn().mockResolvedValue({ affected: 1 }) };
  const insert = { insert: jest.fn().mockReturnThis(), values: jest.fn().mockReturnThis(), onConflict: jest.fn().mockReturnThis(), execute: jest.fn() };
  const manager = { getRepository: model => model === Review ? reviews : model === Review_Alert_Work ? { createQueryBuilder: () => insert } : { findOneBy: async () => null } };
  runTransaction.mockImplementation(callback => callback(manager));
  const repo = new ReviewRepository(); jest.spyOn(repo, "assertPublicationAllowed").mockResolvedValue(); jest.spyOn(repo, "completeReviewRequest").mockResolvedValue();
  await repo.publishDraft({ reviewId: "r1", expectedUpdatedAt: now - 1, updatedAt: now, authorize: async () => true });
  expect(insert.values).toHaveBeenCalledWith({ id: "r1", payload: JSON.stringify({ reviewId: "r1", publishedAt: now, phase: "publication" }), due_at: now, version: 0 });
  reviews.update.mockResolvedValue({ affected: 0 }); insert.execute.mockClear();
  expect(await repo.publishDraft({ reviewId: "r1", expectedUpdatedAt: now - 1, updatedAt: now })).toBeNull(); expect(insert.execute).not.toHaveBeenCalled();
});
test("alert schedule is separate from invitations and processes a bounded repository batch", async () => {
  repository.due.mockResolvedValue([job("publication")]); await service.run(); expect(sent.length).toBe(2);
  const run = jest.spyOn(ReviewAlertProcessingService.prototype, "run").mockResolvedValue({ processed: 0 });
  const invites = jest.spyOn(ReviewService.prototype, "processReviewRequests").mockResolvedValue([]);
  const event = name => ({ source: "aws.events", "detail-type": "Scheduled Event", resources: [`arn:aws:events:eu-north-1:123:rule/${name}`] });
  await expect(handler(event("domits-review-alerts"))).resolves.toEqual({ processed: 0 });
  expect(run).toHaveBeenCalledTimes(1); expect(invites).not.toHaveBeenCalled();
  run.mockRejectedValueOnce(new Error("worker failed"));
  await expect(handler(event("domits-review-alerts"))).rejects.toThrow("worker failed");
  await handler(event("domits-review-requests")); expect(invites).toHaveBeenCalledTimes(1);
});
test("queue bounds reads and advances only the version it evaluated", async () => {
  const store = { find: jest.fn(), update: jest.fn() }; Database.getInstance.mockResolvedValue({ getRepository: () => store });
  const repo = new ReviewAlertWorkRepository(); await repo.due(now); await repo.advance(job("publication"), { phase: "overdue" }, null);
  expect(store.find).toHaveBeenCalledWith(expect.objectContaining({ take: 25, order: { due_at: "ASC", id: "ASC" } }));
  expect(store.update).toHaveBeenCalledWith({ id: "r1", version: 0 }, { version: 1, due_at: null, payload: '{"phase":"overdue"}' });
});
test("scan persists a property cursor after a bounded page", async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({ property_id: `p${String(i).padStart(2, "0")}`, trend_status: "DECLINING" }));
  repository.trend.mockImplementation(async (_, options) => options.propertyId ? rows.filter(row => row.property_id === options.propertyId) : rows);
  const work = { id: "trend", version: 2, payload: JSON.stringify({ end: now, afterHost: "" }) };
  await service.process(work); expect(sent).toHaveLength(25);
  expect(repository.advance).toHaveBeenLastCalledWith(work, { end: now, afterHost: "", host: "h1", afterProperty: "p24" }, now + 1, []);
});
test("the scan queues property retries as it advances past a failed page boundary", async () => {
  const rows = Array.from({ length: 26 }, (_, i) => ({
    property_id: `p${String(i).padStart(2, "0")}`, trend_status: "DECLINING",
  }));
  repository.trend.mockResolvedValue(rows);
  delivery.deliver.mockImplementation(async ({ propertyId }) =>
    [{ status: ["p00", "p24"].includes(propertyId) ? "FAILED" : "SENT" }]);
  const work = { id: "trend", version: 2, payload: JSON.stringify({ end: now, afterHost: "" }) };
  await service.process(work);
  expect(delivery.deliver).toHaveBeenCalledTimes(25);
  expect(delivery.deliver).toHaveBeenCalledWith(expect.objectContaining({ propertyId: "p01" }), expect.anything());
  expect(repository.advance).toHaveBeenCalledWith(work,
    { end: now, afterHost: "", host: "h1", afterProperty: "p24" }, now + 1,
    ["p00", "p24"].map(propertyId => ({
      payload: { end: now, host: "h1", propertyId, attempts: 1 }, dueAt: now + 60000,
    })));
});

test("a trend retry processes only its property in the original window", async () => {
  const trend = { property_id: "p2", trend_status: "DECLINING" };
  repository.trend.mockResolvedValue([trend]);
  const payload = { end: now - 86400000, host: "h1", propertyId: "p2", attempts: 1 };
  const work = { id: "retry", version: 0, payload: JSON.stringify(payload) };
  await service.process(work);
  expect(repository.trend).toHaveBeenCalledWith("h1", expect.objectContaining({ propertyId: "p2", endExclusive: payload.end }));
  expect(sent).toHaveLength(1);
  expect(repository.advance).toHaveBeenCalledWith(work, payload, null);
});

test("one tick scans several hosts but stops after five pages", async () => {
  repository.due.mockResolvedValue([{ id: "trend", version: 0, payload: JSON.stringify({ end: now, afterHost: "" }) }]);
  repository.nextHost.mockImplementation(async after => `${after}h`);
  await service.run();
  expect(repository.trend.mock.calls.map(([host]) => host)).toEqual(["h", "hh", "hhh", "hhhh", "hhhhh"]);
  expect(repository.advance.mock.calls.map(([work]) => work.version)).toEqual([0, 1, 2, 3, 4]);
});

test("migration waits for DSQL index readiness in both schemas", async () => {
  const query = jest.fn(async sql => {
    if (sql.startsWith("CREATE INDEX ASYNC")) return [{ job_id: "job" }];
    if (sql === "CALL sys.wait_for_job($1)") return [];
    if (sql.includes("pg_catalog.pg_index")) return [{ indisvalid: true }];
    if (!sql.startsWith("CREATE TABLE")) throw new Error(`Unexpected SQL: ${sql}`);
  });
  const migration = new CreateReviewAlertWork20261115();
  const runner = { connection: { options: { host: "db.dsql.example" } }, query };
  await migration.up(runner);
  expect(query.mock.calls.filter(([sql]) => sql.includes("CREATE TABLE"))).toHaveLength(2);
  expect(query.mock.calls.filter(([sql]) => sql.startsWith("CALL"))).toEqual([
    ["CALL sys.wait_for_job($1)", ["job"]],
    ["CALL sys.wait_for_job($1)", ["job"]],
  ]);
  expect(migration.transaction).toBe(false);
  query.mockClear();
  const activeRunner = { ...runner, isTransactionActive: true };
  await expect(migration.up(activeRunner)).rejects.toThrow("requires autocommit");
  await expect(migration.down(activeRunner)).rejects.toThrow("requires autocommit");
  expect(query).not.toHaveBeenCalled();
});

test("the migration checks index validity when DSQL returns no procedure row", async () => {
  const query = jest.fn(async sql => {
    if (sql.startsWith("CREATE INDEX ASYNC")) return [{ job_id: "job" }];
    if (sql.includes("pg_catalog.pg_index")) return [{ indisvalid: true }];
    return [];
  });
  const runner = { connection: { options: { host: "db.dsql.example" } }, query };
  const migration = new CreateReviewAlertWork20261115();
  await migration.up(runner);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("i.indisvalid"), ["test.review_alert_work"]);
  query.mockImplementation(async () => []);
  await expect(migration.up(runner)).rejects.toThrow("index is not valid in main");
});
