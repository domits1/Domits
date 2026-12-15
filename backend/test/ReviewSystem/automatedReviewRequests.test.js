jest.mock("../../functions/ReviewSystem/data/reviewInvitationRepository.js", () => ({
  ReviewInvitationRepository: jest.fn(() => ({ getDetails: jest.fn().mockResolvedValue({ propertyTitle: "Canal Loft", city: "Amsterdam" }) })),
}));
jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { DataSource, SelectQueryBuilder, InsertQueryBuilder, UpdateQueryBuilder } from "typeorm";
import { Property } from "database/models/Property";
import { Booking } from "database/models/Booking";
import { Review } from "database/models/Review";
import { Review_Request } from "database/models/Review_Request";
import { ReviewService } from "../../functions/ReviewSystem/business/service/reviewService.js";
import { ReviewRepository } from "../../functions/ReviewSystem/data/reviewRepository.js";
import { handler } from "../../functions/ReviewSystem/index.js";
import { ReviewNotificationRepository } from "../../functions/ReviewSystem/data/reviewNotificationRepository.js";
import { ReviewRequestNotifier } from "../../functions/ReviewSystem/business/service/reviewRequestNotifier.js";
const originalFrontendUrl = process.env.FRONTEND_URL;
const originalNodeEnv = process.env.NODE_ENV;
const originalLocalFlag = process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS;
const originalStartAt = process.env.REVIEW_REQUEST_START_AT;
const now = 1800000000000;
const booking = { id: "b1", guestid: "12345678-1234-1234-1234-123456789abc", hostid: "h1", property_id: "p1", departuredate: now - 1, status: "paid" };

test.each([
  [undefined, "https://domits.com"],
  ["", "https://domits.com"],
  ["https://acceptance.domits.com", "https://acceptance.domits.com"],
  ["https://localhost:3000", "https://localhost:3000"],
  ["http://localhost:3000", "http://localhost:3000"],
])("uses frontend URL %s for invitation links", async (frontendUrl, origin) => {
  if (frontendUrl?.startsWith("http://localhost")) {
    process.env.NODE_ENV = "development";
    process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = "true";
  }
  const previous = process.env.FRONTEND_URL;
  try {
    if (frontendUrl === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = frontendUrl;
    const response = body => ({ Payload: Buffer.from(JSON.stringify({ statusCode: 200, body })) });
    const client = { send: jest.fn()
      .mockResolvedValueOnce(response(JSON.stringify([{ Attributes: [{ Name: "email", Value: "guest@example.com" }] }])))
      .mockResolvedValueOnce(response("Email sent")) };
    await new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client }) }).send({ ...booking, id: "booking & one" });
    const payload = JSON.parse(Buffer.from(client.send.mock.calls[1][0].input.Payload).toString());
    const link = new URL(payload.body.body.match(/Share your experience: (https?:\/\/\S+)/)[1]);
    expect(link.origin).toBe(origin);
    expect(link.pathname).toBe("/review");
    expect(link.searchParams.get("bookingId")).toBe("booking & one");
  } finally {
    if (previous === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = previous;
  }
});

let repository, notifier, service;
beforeEach(() => {
  delete process.env.FRONTEND_URL;
  process.env.NODE_ENV = "test";
  delete process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS;
  process.env.REVIEW_REQUEST_START_AT = String(now - 1000);
  repository = {
    getReviewSchedule: jest.fn().mockResolvedValue({ enabled: true, delayHours: 0 }),
    findReviewRequestCandidates: jest.fn().mockResolvedValue([booking]),
    claimReviewRequest: jest.fn().mockResolvedValue({ id: "r1", sendCount: 1 }),
    findBookingById: jest.fn().mockResolvedValue(booking),
    findReviewByBookingTypeAndReviewer: jest.fn().mockResolvedValue(null),
    finishReviewRequest: jest.fn().mockResolvedValue({ affected: 1 }),
  };
  notifier = { send: jest.fn().mockResolvedValue(undefined) };
  service = new ReviewService({ repository, notifier, now: () => now });
});
afterEach(() => {
  if (originalFrontendUrl === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = originalFrontendUrl;
  if (originalStartAt === undefined) delete process.env.REVIEW_REQUEST_START_AT;
  else process.env.REVIEW_REQUEST_START_AT = originalStartAt;
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
  if (originalLocalFlag === undefined) delete process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS;
  else process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = originalLocalFlag;
  jest.restoreAllMocks();
});
test.each(["paid", "confirmed"])("sends for completed %s bookings", async status => {
  repository.findBookingById.mockResolvedValue({ ...booking, status });
  expect((await service.processReviewRequests())[0].status).toBe("SENT");
  expect(notifier.send).toHaveBeenCalledWith({ ...booking, status }, expect.any(URL));
  expect(repository.findReviewByBookingTypeAndReviewer).toHaveBeenCalledWith({
    booking_id: "b1", reviewer_user_id: "12345678-1234-1234-1234-123456789abc", review_type: "GUEST_TO_PROPERTY",
  });
});
test.each([{ status: "cancelled" }, { departuredate: null }, { departuredate: "invalid" },
  { departuredate: now + 1 }, { departuredate: 0 }, { departuredate: -1 }, { departuredate: 1.5 }, { property_id: "other" }, { guestid: "" }])("skips invalid booking %j", async changes => {
  repository.findBookingById.mockResolvedValue({ ...booking, ...changes });
  expect((await service.processReviewRequests())[0].status).toBe("CANCELLED");
  expect(notifier.send).not.toHaveBeenCalled();
});
test("does not send when a review exists or another worker won the claim", async () => {
  repository.findReviewByBookingTypeAndReviewer.mockResolvedValue({ id: "existing" });
  await service.processReviewRequests();
  repository.claimReviewRequest.mockResolvedValue(null);
  expect((await service.processReviewRequests())[0].status).toBe("SKIPPED");
  expect(notifier.send).not.toHaveBeenCalled();
});
test("tracks delivery failures and exposes acknowledgement failures", async () => {
  notifier.send.mockRejectedValue(new Error("delivery"));
  expect((await service.processReviewRequests())[0].status).toBe("FAILED");
  expect(repository.finishReviewRequest).toHaveBeenCalledWith("r1", "FAILED", now);
  repository.finishReviewRequest.mockRejectedValue(new Error("database"));
  await expect(service.processReviewRequests()).resolves.toEqual([
    { bookingId: "b1", status: "RECONCILIATION_REQUIRED" },
  ]);
});
test.each(["http://example.com", "not a url"])("stops the batch before claiming when FRONTEND_URL is %s", async frontendUrl => {
  process.env.FRONTEND_URL = frontendUrl;
  try {
    await expect(service.processReviewRequests()).rejects.toMatchObject({ code: "INVALID_FRONTEND_URL" });
    expect(repository.findReviewRequestCandidates).not.toHaveBeenCalled();
    expect(repository.claimReviewRequest).not.toHaveBeenCalled();
  } finally {
    delete process.env.FRONTEND_URL;
  }
});
test("tags a property details failure so the log names its cause", async () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  const response = body => ({ Payload: Buffer.from(JSON.stringify({ statusCode: 200, body })) });
  const client = { send: jest.fn().mockResolvedValueOnce(response(JSON.stringify([
    { Attributes: [{ Name: "email", Value: "guest@example.com" }] },
  ]))) };
  const failing = { getDetails: jest.fn().mockRejectedValue(new Error("connection reset")) };
  service = new ReviewService({ repository, notifier: new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client }), invitationRepository: failing }), now: () => now });
  expect((await service.processReviewRequests())[0].status).toBe("OPEN");
  expect(client.send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({
    errorCode: "PROPERTY_DETAILS_UNAVAILABLE", dependency: "database",
  });
});
test("integrates repository claims, email delivery and acknowledgement without duplicate sends", async () => {
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, Property] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  let claimed = false;
  jest.spyOn(InsertQueryBuilder.prototype, "execute").mockResolvedValue({});
  jest.spyOn(db.getRepository(Review_Request), "findOne").mockResolvedValue({ id: "r1" });
  jest.spyOn(UpdateQueryBuilder.prototype, "execute").mockImplementation(async function () {
    if (this.getQuery().includes('"claimed_at" =')) {
      expect(this.getQuery()).toContain('"claimed_at" IS NULL AND "last_sent_at" IS NULL');
      const affected = claimed ? 0 : 1; claimed = true; return { affected };
    }
    return { affected: 1 };
  });
  const response = body => ({ Payload: Buffer.from(JSON.stringify({ statusCode: 200, body })) });
  const client = { send: jest.fn().mockResolvedValueOnce(response(JSON.stringify([
    { Attributes: [{ Name: "email", Value: "guest@example.com" }] },
  ]))).mockResolvedValueOnce(response("Email sent")) };
  const real = new ReviewRepository();
  real.getReviewSchedule = repository.getReviewSchedule;
  real.findBookingById = repository.findBookingById;
  real.findReviewByBookingTypeAndReviewer = repository.findReviewByBookingTypeAndReviewer;
  service = new ReviewService({ repository: real, notifier: new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client }) }), now: () => now });
  const results = await Promise.all([service.processReviewRequest(booking), service.processReviewRequest(booking)]);
  expect(results.map(result => result.status).sort()).toEqual(["SENT", "SKIPPED"]);
  const payload = JSON.parse(Buffer.from(client.send.mock.calls[1][0].input.Payload).toString());
  expect(payload.body.toEmail).toBe("guest@example.com");
  expect(payload.body.body).toContain("/review?bookingId=b1");
  const query = jest.spyOn(SelectQueryBuilder.prototype, "getMany").mockResolvedValue([]);
  await real.findReviewRequestCandidates(now);
  expect(query.mock.instances[0].getQuery()).toContain('"existing"."id" IS NULL');
  expect(query.mock.instances[0].getQuery()).toContain('COALESCE("schedule"."review_requests_enabled", TRUE) = TRUE');
  expect(query.mock.instances[0].getQuery()).toContain('"stay"."departuredate" + COALESCE("schedule"."review_request_delay_hours", 0) * 3600000 <= :scheduleNow');
  expect(query.mock.instances[0].getParameters().accountGuestPattern).toBeDefined();
  expect(query.mock.instances[0].getParameters()).toMatchObject({ stayStatuses: ["paid", "confirmed"], stayNow: now });
});
test("rejects email Lambda failures and missing addresses", async () => {
  const client = { send: jest.fn().mockResolvedValue({ FunctionError: "Unhandled", Payload: Buffer.from("{}") }) };
  await expect(new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client }) }).send(booking)).rejects.toThrow("dependency failed");
});
test("dispatches scheduled events without affecting HTTP routes", async () => {
  const run = jest.spyOn(ReviewService.prototype, "processReviewRequests").mockResolvedValue([]);
  expect((await handler({ source: "aws.events", "detail-type": "Scheduled Event",
    resources: ["arn:aws:events:eu-north-1:123456789012:rule/domits-review-requests"] })).statusCode).toBe(200);
  expect(run).toHaveBeenCalledTimes(1);
});
test("does not deliver without an email or after a failed email response", async () => {
  const payload = body => ({ Payload: Buffer.from(JSON.stringify({ statusCode: 200, body })) });
  const missing = { send: jest.fn().mockResolvedValue(payload("[]")) };
  await expect(new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client: missing }) }).send(booking)).rejects.toThrow("account is unavailable");
  expect(missing.send).toHaveBeenCalledTimes(1);
  const failed = { send: jest.fn().mockResolvedValueOnce(payload(JSON.stringify([
    { Attributes: [{ Name: "email", Value: "guest@example.com" }] },
  ]))).mockResolvedValueOnce({ Payload: Buffer.from('{"statusCode":500}') }) };
  await expect(new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client: failed }) }).send(booking)).rejects.toThrow("dependency failed");
});

test("continues the batch after a claim or acknowledgement failure", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  repository.findReviewRequestCandidates.mockResolvedValue([booking, { ...booking, id: "b2" }]);
  repository.claimReviewRequest.mockRejectedValueOnce(new Error("database"));
  const result = await service.processReviewRequests();
  expect(result.map(row => row.status)).toEqual(["RECONCILIATION_REQUIRED", "SENT"]);
  expect(notifier.send).toHaveBeenCalledTimes(1);
});

test("does not overwrite completion when acknowledging an in-flight email", async () => {
  const record = { id: "r1", status: "COMPLETED", completedAt: now - 1 };
  const update = jest.fn(async (where, fields) => {
    const matches = typeof where.status === "string" ? record.status === where.status : where.status._value.includes(record.status);
    if (matches) Object.assign(record, fields);
    return { affected: matches ? 1 : 0 };
  });
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ update }) });
  await new ReviewRepository().finishReviewRequest("r1", "SENT", now);
  expect(record).toEqual({ id: "r1", status: "COMPLETED", completedAt: now - 1, lastSentAt: now });
});

test.each([undefined, "", "invalid", "0", "-1", "1.5"])("fails closed with invalid rollout configuration %s", async startAt => {
  if (startAt === undefined) delete process.env.REVIEW_REQUEST_START_AT;
  else process.env.REVIEW_REQUEST_START_AT = startAt;
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, Property] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  await expect(new ReviewRepository().findReviewRequestCandidates(now)).rejects.toThrow("REVIEW_REQUEST_START_AT");
});

test.each([now - 1000, now - 40 * 86400000])("limits candidates to rollout and recent checkouts: %s", async startAt => {
  process.env.REVIEW_REQUEST_START_AT = String(startAt);
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, Property] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  const getMany = jest.spyOn(SelectQueryBuilder.prototype, "getMany").mockResolvedValue([]);
  await new ReviewRepository().findReviewRequestCandidates(now);
  const query = getMany.mock.instances[0];
  expect(query.getQuery()).toContain('"stay"."departuredate" >=');
  expect(query.getParameters().requestCutoff).toBe(Math.max(startAt, now - 30 * 86400000));
});

test.each([
  ["TRANSPORT_FAILED", () => Promise.reject(new Error("transport"))],
  ["INVALID_RESPONSE", async () => ({ Payload: Buffer.from("invalid") })],
  ["FUNCTION_FAILED", async () => ({ FunctionError: "Unhandled" })],
  ["UNSUCCESSFUL_RESPONSE", async () => ({ Payload: Buffer.from('{"statusCode":500}') })],
])("identifies dependency failure %s", async (code, send) => {
  await expect(new ReviewNotificationRepository({ client: { send } }).invoke("GetUserInfo", {})).rejects.toMatchObject({
    code: `GetUserInfo_${code}`, dependency: "GetUserInfo",
  });
});


test.each(["Invalid rollout configuration", "Database unavailable"])(
  "rejects scheduled candidate selection failures: %s", async message => {
    const error = new Error(message);
    jest.spyOn(ReviewRepository.prototype, "findReviewRequestCandidates").mockRejectedValue(error);
    await expect(handler({
      source: "aws.events", "detail-type": "Scheduled Event",
      resources: ["arn:aws:events:eu-north-1:123456789012:rule/domits-review-requests"],
    })).rejects.toBe(error);
  }
);


test.each(["dbw-12345678-1234-1234-1234-123456789abc", "CHANNEX_GUEST:reservation", "OTHER_GUEST:reservation"])("does not notify non-account guest %s", async guestid => {
  const candidate = { ...booking, guestid };
  repository.findBookingById.mockResolvedValue(candidate);
  expect((await service.processReviewRequest(candidate)).status).toBe("CANCELLED");
  expect(notifier.send).not.toHaveBeenCalled();
});

test("releases a claim when preparation fails before email invocation", async () => {
  notifier.send.mockRejectedValue(Object.assign(new Error("lookup"), { safeToRetry: true }));
  expect((await service.processReviewRequests())[0].status).toBe("OPEN");
  expect(repository.finishReviewRequest).toHaveBeenCalledWith("r1", "OPEN", now);
});

test("releases a claim when fresh booking lookup fails", async () => {
  repository.findBookingById.mockRejectedValue(new Error("database"));
  expect((await service.processReviewRequests())[0].status).toBe("OPEN");
  expect(notifier.send).not.toHaveBeenCalled();
});

test("stops claiming when the invocation budget is low", async () => {
  repository.findReviewRequestCandidates.mockResolvedValue([booking, { ...booking, id: "b2" }]);
  const getRemainingTimeInMillis = jest.fn().mockReturnValueOnce(60000).mockReturnValueOnce(60000).mockReturnValue(29999);
  expect(await service.processReviewRequests({ getRemainingTimeInMillis })).toHaveLength(1);
  expect(repository.claimReviewRequest).toHaveBeenCalledTimes(1);
});

test("does not claim anything when the invocation budget is exhausted", async () => {
  expect(await service.processReviewRequests({ getRemainingTimeInMillis: () => 1000 })).toEqual([]);
  expect(repository.claimReviewRequest).not.toHaveBeenCalled();
});

test("marks lookup failures retryable but preserves uncertain email failures", async () => {
  const lookup = new ReviewRequestNotifier({ repository: { getGuest: jest.fn().mockRejectedValue(new Error("throttled")) } });
  await expect(lookup.send(booking)).rejects.toMatchObject({ safeToRetry: true });
  const response = { Payload: Buffer.from(JSON.stringify({ statusCode: 200, body: [{ Attributes: [{ Name: "email", Value: "guest@example.com" }] }] })) };
  const email = new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client: { send: jest.fn().mockResolvedValueOnce(response).mockRejectedValue(new Error("timeout")) } }) });
  await expect(email.send(booking)).rejects.toMatchObject({ dependency: "EmailNotificationService" });
  await expect(new ReviewRequestNotifier({ repository: { getGuest: async () => [] } }).send(booking))
    .rejects.toMatchObject({ terminal: true, safeToRetry: false });
});

test("release clears claims only on unsent SENDING rows", async () => {
  const update = jest.fn().mockResolvedValue({ affected: 1 });
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ update }) });
  await new ReviewRepository().finishReviewRequest("r1", "OPEN", now);
  expect(update.mock.calls[0][0]).toMatchObject({ id: "r1", status: "SENDING", lastSentAt: expect.objectContaining({ _type: "isNull" }) });
  expect(update.mock.calls[0][1]).toEqual({ status: "OPEN", claimedAt: null, updatedAt: now });
});


test("releases the claim if booking checks consume the send budget", async () => {
  expect((await service.processReviewRequests({ getRemainingTimeInMillis: jest.fn().mockReturnValueOnce(60000).mockReturnValue(24000) }))[0].status).toBe("OPEN");
  expect(notifier.send).not.toHaveBeenCalled();
});

test("release preserves concurrent completion", async () => {
  const record = { status: "COMPLETED", claimedAt: now, sendCount: 1 };
  const update = jest.fn(async (where, values) => {
    if (where.status !== record.status) return { affected: 0 };
    Object.assign(record, values);
    return { affected: 1 };
  });
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ update }) });
  await new ReviewRepository().finishReviewRequest("r1", "OPEN", now);
  expect(record).toEqual({ status: "COMPLETED", claimedAt: now, sendCount: 1 });
});

test("bounds dependency invocation with an abort signal", async () => {
  const client = { send: jest.fn().mockResolvedValue({ Payload: Buffer.from('{"statusCode":200,"body":[]}') }) };
  await new ReviewNotificationRepository({ client }).invoke("GetUserInfo", {});
  expect(client.send.mock.calls[0][1].abortSignal).toBeInstanceOf(AbortSignal);
});

test("forwards Lambda context through scheduled controller dispatch", async () => {
  const context = { getRemainingTimeInMillis: () => 60000 };
  const run = jest.spyOn(ReviewService.prototype, "processReviewRequests").mockResolvedValue([]);
  await handler({ source: "aws.events", "detail-type": "Scheduled Event",
    resources: ["arn:aws:events:eu-north-1:123456789012:rule/domits-review-requests"] }, context);
  expect(run).toHaveBeenCalledWith(context);
});


test("preserves the attempt count when releasing a retryable claim", async () => {
  const record = { status: "SENDING", sendCount: 2, claimedAt: now, lastSentAt: null };
  const update = jest.fn(async (_where, fields) => { Object.assign(record, fields); return { affected: 1 }; });
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ update }) });
  await new ReviewRepository().finishReviewRequest("r1", "OPEN", now);
  expect(record).toMatchObject({ status: "OPEN", sendCount: 2, claimedAt: null });
});

test.each([0, 1, 2, null])("atomically claims and increments previous attempts %s", async previous => {
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, Property] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  jest.spyOn(InsertQueryBuilder.prototype, "execute").mockResolvedValue({});
  jest.spyOn(db.getRepository(Review_Request), "findOne").mockResolvedValue({ id: "r1", sendCount: previous });
  const execute = jest.spyOn(UpdateQueryBuilder.prototype, "execute").mockResolvedValue({ affected: 1 });
  expect(await new ReviewRepository().claimReviewRequest(booking, now)).toMatchObject({ sendCount: (previous ?? 0) + 1 });
  const query = execute.mock.instances[0];
  expect(query.getQuery()).toContain('"send_count" = COALESCE("send_count", 0) + 1');
  expect(query.getQuery()).toContain('COALESCE("send_count", 0) <');
  expect(query.getQuery()).toContain('COALESCE("send_count", 0) =');
  expect(query.getParameters()).toMatchObject({ maxAttempts: 3, previousAttempts: previous ?? 0 });
});

test("excludes exhausted OPEN attempts before limiting candidates to fifty", async () => {
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, Property] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  const getMany = jest.spyOn(SelectQueryBuilder.prototype, "getMany").mockResolvedValue([]);
  await new ReviewRepository().findReviewRequestCandidates(now);
  const query = getMany.mock.instances[0];
  const sql = query.getQuery();
  expect(sql).toContain('COALESCE("request"."send_count", 0) <');
  expect(query.getParameters().maxAttempts).toBe(3);
  expect(query.expressionMap.take).toBe(50);
});

test("marks the third retryable processing failure terminal", async () => {
  repository.claimReviewRequest.mockResolvedValue({ id: "r1", sendCount: 3 });
  notifier.send.mockRejectedValue(Object.assign(new Error("temporary"), { safeToRetry: true }));
  expect((await service.processReviewRequests())[0].status).toBe("FAILED");
  expect(repository.finishReviewRequest).toHaveBeenCalledWith("r1", "FAILED", now);
});

test.each([
  [[], "GetUserInfo_USER_NOT_FOUND"],
  [[{ Attributes: [] }], "GUEST_EMAIL_UNAVAILABLE"],
  [[{ Attributes: [{ Name: "email", Value: "  " }] }], "GUEST_EMAIL_UNAVAILABLE"],
])("treats a confirmed missing account/email as terminal: %j", async (users, code) => {
  const notificationRepository = { getGuest: jest.fn().mockResolvedValue(users), sendEmail: jest.fn() };
  service.notifier = new ReviewRequestNotifier({ repository: notificationRepository });
  await expect(service.notifier.send(booking)).rejects.toMatchObject({ code, terminal: true, safeToRetry: false });
  expect((await service.processReviewRequests())[0].status).toBe("FAILED");
  expect(notificationRepository.sendEmail).not.toHaveBeenCalled();
});

test.each([
  { FunctionError: "Unhandled", response: { errorType: "UserNotFoundException" } },
  { response: { statusCode: 404, body: JSON.stringify({ code: "UserNotFoundException" }) } },
])("recognizes confirmed Cognito lookup failure %j", async ({ FunctionError, response }) => {
  const client = { send: jest.fn().mockResolvedValue({ FunctionError, Payload: Buffer.from(JSON.stringify(response)) }) };
  const notificationRepository = new ReviewNotificationRepository({ client });
  await expect(notificationRepository.getGuest(booking.guestid)).rejects.toMatchObject({ terminal: true, code: "GetUserInfo_USER_NOT_FOUND" });
  service.notifier = new ReviewRequestNotifier({ repository: notificationRepository });
  expect((await service.processReviewRequests())[0].status).toBe("FAILED");
});

test.each([
  { statusCode: 429 },
  { statusCode: 503 },
  { statusCode: 404, body: "route unavailable" },
  { statusCode: 200, body: "invalid json" },
  { statusCode: 200, body: {} },
])("temporary or unconfirmed lookup failures release the claim: %j", async response => {
  const client = { send: jest.fn().mockResolvedValue({ Payload: Buffer.from(JSON.stringify(response)) }) };
  service.notifier = new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client }) });
  expect((await service.processReviewRequests())[0].status).toBe("OPEN");
  expect(client.send).toHaveBeenCalledTimes(1);
});

test("fifty failing old bookings cannot indefinitely starve a newer booking", async () => {
  const bookings = Array.from({ length: 51 }, (_, i) => ({ ...booking, id: `b${i}` }));
  const requests = new Map();
  repository.findReviewRequestCandidates.mockImplementation(async () => bookings.filter(row => {
    const request = requests.get(row.id);
    return !request || request.status === "OPEN" && request.sendCount < 3;
  }).slice(0, 50));
  repository.claimReviewRequest.mockImplementation(async row => {
    const request = requests.get(row.id) || { id: row.id, status: "OPEN", sendCount: 0 };
    if (request.status !== "OPEN" || request.sendCount >= 3) return null;
    request.status = "SENDING";
    request.sendCount++;
    requests.set(row.id, request);
    return { ...request };
  });
  repository.findBookingById.mockImplementation(async id => bookings.find(row => row.id === id));
  repository.finishReviewRequest.mockImplementation(async (id, status) => { requests.get(id).status = status; });
  notifier.send.mockImplementation(async row => {
    if (row.id !== "b50") throw Object.assign(new Error("temporary lookup failure"), { safeToRetry: true });
  });
  await service.processReviewRequests();
  await service.processReviewRequests();
  await service.processReviewRequests();
  expect([...requests.values()].every(row => row.status === "FAILED" && row.sendCount === 3)).toBe(true);
  expect((await service.processReviewRequests()).map(row => row.status)).toEqual(["SENT"]);
  expect(requests.get("b50").sendCount).toBe(1);
});

test("emits a content-free warning with progress when the budget stops a batch", async () => {
  const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  repository.findReviewRequestCandidates.mockResolvedValue([booking, { ...booking, id: "b2" }]);
  const context = { getRemainingTimeInMillis: jest.fn()
    .mockReturnValueOnce(60000).mockReturnValueOnce(60000).mockReturnValue(29000) };
  await service.processReviewRequests(context);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(JSON.parse(warn.mock.calls[0][0])).toEqual({ event: "REVIEW_REQUEST_TIME_BUDGET_EXHAUSTED",
    remainingTimeMs: 29000, processedCount: 1, unprocessedCandidateCount: 1 });
  expect(repository.claimReviewRequest).toHaveBeenCalledTimes(1);
});

test("direct processing does not claim below the safety threshold", async () => {
  expect((await service.processReviewRequest(booking, { getRemainingTimeInMillis: () => 29999 })).status).toBe("TIME_BUDGET_EXHAUSTED");
  expect(repository.claimReviewRequest).not.toHaveBeenCalled();
});

test("does not flag terminal lookup failures as uncertain email delivery", async () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  service.notifier = new ReviewRequestNotifier({ repository: { getGuest: async () => [{ Attributes: [] }] } });
  await service.processReviewRequests();
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ status: "FAILED", terminal: true, requiresReconciliation: false });
});


test.each([3, 4])("refuses an exhausted claim with %s prior attempts", async previous => {
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, Property] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  jest.spyOn(InsertQueryBuilder.prototype, "execute").mockResolvedValue({});
  jest.spyOn(db.getRepository(Review_Request), "findOne").mockResolvedValue({ id: "r1", sendCount: previous });
  jest.spyOn(UpdateQueryBuilder.prototype, "execute").mockImplementation(async function () {
    const { maxAttempts, previousAttempts } = this.getParameters();
    expect(this.getQuery()).toContain('COALESCE("send_count", 0) <');
    return { affected: previousAttempts < maxAttempts ? 1 : 0 };
  });
  expect(await new ReviewRepository().claimReviewRequest(booking, now)).toBeNull();
});

test("uncertain email delivery retains a claim instead of releasing it", async () => {
  const client = { send: jest.fn()
    .mockResolvedValueOnce({ Payload: Buffer.from(JSON.stringify({ statusCode: 200,
      body: [{ Attributes: [{ Name: "email", Value: "guest@example.com" }] }] })) })
    .mockRejectedValue(new Error("connection reset after invocation")) };
  service.notifier = new ReviewRequestNotifier({ repository: new ReviewNotificationRepository({ client }) });
  expect((await service.processReviewRequests())[0].status).toBe("FAILED");
  expect(repository.finishReviewRequest).toHaveBeenCalledWith("r1", "FAILED", now);
  expect(repository.finishReviewRequest).not.toHaveBeenCalledWith("r1", "OPEN", now);
  expect(client.send).toHaveBeenCalledTimes(2);
});


test("successful delivery followed by acknowledgement failure never releases the claim", async () => {
  repository.finishReviewRequest.mockRejectedValue(new Error("acknowledgement database failure"));
  expect((await service.processReviewRequests())[0].status).toBe("RECONCILIATION_REQUIRED");
  expect(notifier.send).toHaveBeenCalledTimes(1);
  expect(repository.finishReviewRequest).toHaveBeenCalledWith("r1", "SENT", now);
  expect(repository.finishReviewRequest).not.toHaveBeenCalledWith("r1", "OPEN", now);
});

test("a terminal failure cannot overwrite concurrent publication completion", async () => {
  const record = { status: "COMPLETED", completedAt: now, sendCount: 1 };
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ update: async (where, fields) => {
    if (where.status === record.status) Object.assign(record, fields);
    return { affected: 0 };
  } }) });
  await new ReviewRepository().finishReviewRequest("r1", "FAILED", now);
  expect(record).toEqual({ status: "COMPLETED", completedAt: now, sendCount: 1 });
});


test.each(["http://example.com", "http://localhost:3000", "https://user:password@example.com", "domits.com", "/review", "//domits.com", "ftp://domits.com", "javascript:alert(1)", "https://", "https:domits.com",
  'https://domits.com"/', "https://domits.com'/", '"https://domits.com"', 'https://domits.com/"',
])(
  "fails before selection or claiming with invalid FRONTEND_URL %s", async frontendUrl => {
    process.env.FRONTEND_URL = frontendUrl;
    await expect(service.processReviewRequests()).rejects.toThrow("FRONTEND_URL must be an absolute HTTPS URL");
    expect(repository.findReviewRequestCandidates).not.toHaveBeenCalled();
    expect(repository.claimReviewRequest).not.toHaveBeenCalled();
    expect(repository.finishReviewRequest).not.toHaveBeenCalled();
    expect(notifier.send).not.toHaveBeenCalled();
  }
);

test.each([
  [undefined, "https://domits.com"],
  ["", "https://domits.com"],
  ["https://domits.com", "https://domits.com"],
  ["https://acceptance.domits.com", "https://acceptance.domits.com"],
  ["http://localhost:3000", "http://localhost:3000"],
  ["https://DOMITS.com/", "https://domits.com"],
  ["https://domits.com:443/", "https://domits.com"],
])("validates FRONTEND_URL %s once per batch and reuses it for links", async (frontendUrl, origin) => {
  if (frontendUrl?.startsWith("http://localhost")) {
    process.env.NODE_ENV = "development";
    process.env.ALLOW_LOCAL_REVIEW_EMAIL_URLS = "true";
  }
  if (frontendUrl === undefined) delete process.env.FRONTEND_URL;
  else process.env.FRONTEND_URL = frontendUrl;
  const validate = jest.spyOn(service, "reviewRequestFrontendUrl");
  const notificationRepository = {
    getGuest: jest.fn().mockResolvedValue([{ Attributes: [{ Name: "email", Value: "guest@example.com" }] }]),
    sendEmail: jest.fn().mockResolvedValue(undefined),
  };
  service.notifier = new ReviewRequestNotifier({ repository: notificationRepository });
  repository.findReviewRequestCandidates.mockImplementation(async () => {
    process.env.FRONTEND_URL = "invalid-after-validation";
    return [booking, { ...booking, id: "b2" }];
  });
  repository.findBookingById.mockImplementation(async id => ({ ...booking, id }));
  expect((await service.processReviewRequests()).map(row => row.status)).toEqual(["SENT", "SENT"]);
  expect(validate).toHaveBeenCalledTimes(1);
  expect(notificationRepository.sendEmail).toHaveBeenCalledTimes(2);
  const links = notificationRepository.sendEmail.mock.calls.map(([body]) => new URL(body.body.match(/Share your experience: (\S+)/)[1]));
  expect(links.map(link => link.origin)).toEqual([origin, origin]);
  expect(links.map(link => link.pathname)).toEqual(["/review", "/review"]);
  expect(links.map(link => link.searchParams.get("bookingId"))).toEqual(["b1", "b2"]);
});

test("propagates invalid frontend configuration through the scheduled Lambda handler", async () => {
  process.env.FRONTEND_URL = "domits.com";
  const select = jest.spyOn(ReviewRepository.prototype, "findReviewRequestCandidates");
  const claim = jest.spyOn(ReviewRepository.prototype, "claimReviewRequest");
  const send = jest.spyOn(ReviewRequestNotifier.prototype, "send");
  await expect(handler({ source: "aws.events", "detail-type": "Scheduled Event",
    resources: ["arn:aws:events:eu-north-1:123456789012:rule/domits-review-requests"] }))
    .rejects.toThrow("FRONTEND_URL must be an absolute HTTPS URL");
  expect(select).not.toHaveBeenCalled();
  expect(claim).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});


test("property detail lookup failure is a retryable preparation error without email delivery", async () => {
  const getGuest = jest.fn().mockResolvedValue([{ Attributes: [{ Name: "email", Value: "guest@example.com" }] }]);
  const sendEmail = jest.fn();
  service.notifier = new ReviewRequestNotifier({ repository: { getGuest, sendEmail },
    invitationRepository: { getDetails: jest.fn().mockRejectedValue(new Error("database unavailable")) } });
  expect((await service.processReviewRequests())[0].status).toBe("OPEN");
  expect(sendEmail).not.toHaveBeenCalled();
});
