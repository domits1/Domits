jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { LambdaClient } from "@aws-sdk/client-lambda";
import { ReviewAlertRules } from "../../functions/ReviewSystem/business/model/reviewAlertRules.js";
import { Property } from "database/models/Property";
import { Review } from "database/models/Review";
import { Review_Alert } from "database/models/Review_Alert";
import { Host_Notification_Preferences } from "database/models/Host_Notification_Preferences";
import { ReviewAlertNotificationService } from "../../functions/ReviewSystem/business/service/reviewAlertNotificationService.js";
import { ReviewAlertRecipientRepository } from "../../functions/ReviewSystem/data/reviewAlertRecipientRepository.js";
import { ReviewAlertRepository } from "../../functions/ReviewSystem/data/reviewAlertRepository.js";

const event = { type: "NEW_REVIEW", propertyId: "p1", reviewId: "r1", eventKey: "publication:r1:1",
  eventTimestamp: 1800000000000, overallRating: 2 };
let repository, recipients, preferences, notifier, logger, service;
beforeEach(() => {
  const claimed = new Set();
  const emailClaims = new Set();
  repository = { createAlertIfMissing: jest.fn(async row => {
    const key = JSON.stringify([row.recipient_user_id, row.event_key]);
    if (claimed.has(key)) return false;
    claimed.add(key); return true;
  }), claimEmailForAlert: jest.fn(async (recipient, eventKey) => {
    const key = JSON.stringify([recipient, eventKey]);
    if (emailClaims.has(key)) return false;
    emailClaims.add(key); return true;
  }) };
  recipients = { resolve: jest.fn().mockResolvedValue([{ userId: "host", role: "owner" }, { userId: "manager", role: "manager" }]) };
  preferences = { findByUserId: jest.fn().mockResolvedValue(null) };
  notifier = { invoke: jest.fn(async name => name === "GetUserInfo"
    ? [{ Attributes: [{ Name: "email", Value: "host@example.com" }] }] : undefined) };
  logger = { error: jest.fn() };
  service = new ReviewAlertNotificationService({ repository, recipients, preferences, notifier, logger });
});

test.each([
  ["NEW_REVIEW", "New guest review for your property", "Your property has received a new guest review.", "Guest rating: 2/5"],
  ["LOW_RATING", "Low guest rating for your property", "Your property has received a low-rated guest review.", "Guest rating: 2/5"],
  ["DECLINING_RATING", "Your property's review rating is declining", "Your property's average guest review rating has declined.", "Previous average rating: 4.0/5\nCurrent average rating: 2.0/5"],
  ["RESPONSE_OVERDUE", "A guest review is waiting for your response", "A guest review has passed the response deadline and is still waiting for a host response.", "Guest rating: 2/5"],
])("delivers readable %s email", async (type, subject, summary, scores) => {
  const input = { ...event, type, previousRating: 4, currentRating: 2,
    ...(type === "DECLINING_RATING" ? { reviewId: undefined } : {}) };
  expect((await service.deliver(input)).map(result => result.status)).toEqual(["SENT", "SENT"]);
  expect(repository.createAlertIfMissing).toHaveBeenCalledWith(expect.objectContaining({
    recipient_user_id: "host", property_id: "p1", alert_type: type,
  }));
  const emails = notifier.invoke.mock.calls.filter(([name]) => name === "EmailNotificationService");
  expect(emails).toHaveLength(2);
  for (const [, payload] of emails) {
    expect(payload.body).toEqual({ toEmail: "host@example.com", subject,
      body: `${summary}\n\n${scores}\n\nView your reviews:\nhttps://domits.com/hostdashboard/reviews` });
  }
  expect(notifier.invoke).toHaveBeenCalledWith("GetUserInfo", { UserId: "manager" });
});

test.each(["NEW_REVIEW", "LOW_RATING", "DECLINING_RATING", "RESPONSE_OVERDUE"])(
  "omits missing or invalid ratings from %s email", async type => {
    await service.deliver({ ...event, type, overallRating: undefined, previousRating: NaN, currentRating: 6 });
    const email = notifier.invoke.mock.calls.find(([name]) => name === "EmailNotificationService")[1].body;
    expect(email.body).toContain("View your reviews:\nhttps://domits.com/hostdashboard/reviews");
    for (const invalid of ["undefined", "NaN", "/5", "Guest rating:", "average rating:"]) {
      expect(email.body).not.toContain(invalid);
    }
  });

test("concurrent duplicate events attempt email once per recipient", async () => {
  await Promise.all([service.deliver(event), service.deliver(event)]);
  expect(notifier.invoke.mock.calls.filter(([name]) => name === "EmailNotificationService")).toHaveLength(2);
  expect((await service.deliver(event)).every(result => result.status === "DUPLICATE")).toBe(true);
});

test("missing recipients or email never invokes email delivery", async () => {
  recipients.resolve.mockResolvedValueOnce([]);
  expect(await service.deliver(event)).toEqual([]);
  expect(repository.createAlertIfMissing).not.toHaveBeenCalled();
  notifier.invoke.mockResolvedValue([]);
  expect((await service.deliver(event)).every(result => result.status === "EMAIL_UNAVAILABLE")).toBe(true);
  expect(notifier.invoke.mock.calls.every(([name]) => name === "GetUserInfo")).toBe(true);
});

test("a manager removed during delivery gets neither an in-app alert nor an email", async () => {
  recipients.resolve.mockImplementation(async (_event, userId) => userId === undefined
    ? [{ userId: "host", role: "owner" }, { userId: "manager", role: "manager" }]
    : [{ userId: "host", role: "owner" }]);
  await expect(service.deliver(event)).resolves.toEqual([
    { recipient: "host", status: "SENT" }, { recipient: "manager", status: "INELIGIBLE" },
  ]);
  expect(repository.createAlertIfMissing).toHaveBeenCalledTimes(1);
  expect(notifier.invoke).not.toHaveBeenCalledWith("GetUserInfo", { UserId: "manager" });
});

test("persistence failures are contained and prevent email", async () => {
  repository.createAlertIfMissing.mockRejectedValue(new Error("database"));
  expect((await service.deliver(event)).every(result => result.status === "FAILED")).toBe(true);
  expect(notifier.invoke).not.toHaveBeenCalled();
  expect(logger.error).toHaveBeenCalledWith("Review alert notification failed", {
    alertType: "NEW_REVIEW", code: "DELIVERY_FAILED",
  });
});

test("ambiguous email failures retain the claim and never resend", async () => {
  notifier.invoke.mockImplementation(async name => {
    if (name === "GetUserInfo") return [{ Attributes: [{ Name: "email", Value: "a@example.com" }] }];
    throw new Error("private server details");
  });
  expect((await service.deliver(event)).every(result => result.status === "FAILED")).toBe(true);
  await service.deliver(event);
  expect(notifier.invoke.mock.calls.filter(([name]) => name === "EmailNotificationService")).toHaveLength(2);
  expect(JSON.stringify(logger.error.mock.calls)).not.toContain("private server details");
});

test.each(["manager_review_received", "manager_low_review", "owner_negative_review"])("respects %s email preferences", async key => {
  preferences.findByUserId.mockResolvedValue({ preferences: JSON.stringify({ [key]: { email: false } }) });
  const type = key === "manager_review_received" ? "NEW_REVIEW" : "LOW_RATING";
  const disabled = key === "owner_negative_review" ? "host" : "manager";
  expect(await service.deliver({ ...event, type })).toEqual(expect.arrayContaining([
    { recipient: disabled, status: "EMAIL_DISABLED" },
    { recipient: disabled === "host" ? "manager" : "host", status: "SENT" },
  ]));
});

test("content and logs exclude arbitrary review fields and destinations", async () => {
  await service.deliver({ ...event, private_feedback: "SECRET", public_review: "UNPUBLISHED",
    title: "HIDDEN", destination: "https://evil.example", recipientUserId: "attacker" });
  const output = JSON.stringify([notifier.invoke.mock.calls, logger.error.mock.calls]);
  for (const secret of ["SECRET", "UNPUBLISHED", "HIDDEN", "evil.example", "attacker"]) expect(output).not.toContain(secret);
});

test.each(["manager_review_received", "manager_low_review", "owner_negative_review"])("honors legacy boolean opt-out for %s", async key => {
  preferences.findByUserId.mockResolvedValue({ preferences: JSON.stringify({ [key]: false }) });
  const type = key === "manager_review_received" ? "NEW_REVIEW" : "LOW_RATING";
  const disabled = key === "owner_negative_review" ? "host" : "manager";
  expect(await service.deliver({ ...event, type })).toEqual(expect.arrayContaining([
    { recipient: disabled, status: "EMAIL_DISABLED" },
    { recipient: disabled === "host" ? "manager" : "host", status: "SENT" },
  ]));
});

test.each([{ type: "INVALID" }, { propertyId: "p\nInjected" }, { eventTimestamp: NaN }, { reviewId: undefined }])(
  "rejects malformed events %j", async changes => {
    expect(await service.deliver({ ...event, ...changes })).toEqual([{ status: "FAILED" }]);
    expect(recipients.resolve).not.toHaveBeenCalled();
  });

test("recipient resolver requires published property reviews and active authenticated managers", async () => {
  const property = { findOne: jest.fn().mockResolvedValue({ id: "p1", hostid: "host" }) };
  const review = { findOne: jest.fn().mockResolvedValue(null) };
  const team = { find: jest.fn().mockResolvedValue([{ member_user_id: "manager" }, { member_user_id: null }]) };
  Database.getInstance.mockResolvedValue({ getRepository: model => model === Property ? property : model === Review ? review : team });
  const resolver = new ReviewAlertRecipientRepository();
  expect(await resolver.resolve(event)).toEqual([]);
  expect(team.find).not.toHaveBeenCalled();
  review.findOne.mockResolvedValue({ id: "r1" });
  expect(await resolver.resolve(event)).toEqual([{ userId: "host", role: "owner" }, { userId: "manager", role: "manager" }]);
  expect(review.findOne.mock.calls[0][0].where).toEqual(expect.objectContaining({
    property_id: "p1", status: "PUBLISHED", publication_status: "PUBLISHED",
  }));
  expect(team.find).toHaveBeenCalledWith({ where: {
    host_id: "host", status: "active", role: "Property Operations Manager",
  } });
});

test.each(["UNREAD", "DISMISSED"])("real alert repository inserts %s with atomic conflict handling", async status => {
  const query = { insert: jest.fn().mockReturnThis(), values: jest.fn().mockReturnThis(),
    onConflict: jest.fn().mockReturnThis(), returning: jest.fn().mockReturnThis(),
    execute: jest.fn().mockResolvedValue({ raw: [{ id: "a1" }] }) };
  const repo = new ReviewAlertRepository({ getDatabase: async () => ({ getRepository: () => ({ createQueryBuilder: () => query }) }) });
  await repo.createAlertIfMissing({ recipient_user_id: "host", property_id: "p1", alert_type: "NEW_REVIEW", event_key: "key", status });
  expect(query.values).toHaveBeenCalledWith(expect.objectContaining({ status }));
  expect(query.onConflict).toHaveBeenCalledWith('(\"recipient_user_id\", \"event_key\") DO NOTHING');
});


test("default notifier invokes Lambda for lookup and delivery", async () => {
  const send = jest.spyOn(LambdaClient.prototype, "send").mockImplementation(async command => ({
    Payload: Buffer.from(JSON.stringify({ statusCode: 200, body: command.input.FunctionName === "GetUserInfo"
      ? JSON.stringify([{ Attributes: [{ Name: "email", Value: "a@example.com" }] }]) : "ok" })),
  }));
  try {
    const query = { insert: jest.fn().mockReturnThis(), values: jest.fn().mockReturnThis(),
      onConflict: jest.fn().mockReturnThis(), returning: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(), set: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ raw: [{ id: "a1" }], affected: 1 }) };
    Database.getInstance.mockResolvedValue({ getRepository: model => {
      if (model === Property) return { findOne: async () => ({ id: "p1", hostid: "host" }) };
      if (model === Review) return { findOne: async () => ({ id: "r1", overall_rating: 2 }) };
      if (model === Review_Alert) return { createQueryBuilder: () => query };
      if (model === Host_Notification_Preferences) return { findOne: async () => null };
      return { find: async () => [{ member_user_id: "manager" }] };
    } });
    // All service dependencies use their production defaults; only external I/O is stubbed.
    const defaults = new ReviewAlertNotificationService();
    expect((await defaults.deliver(event)).map(result => result.status)).toEqual(["SENT", "SENT"]);
    expect(send.mock.calls.map(([command]) => command.input.FunctionName)).toEqual([
      "GetUserInfo", "EmailNotificationService", "GetUserInfo", "EmailNotificationService",
    ]);
  } finally { send.mockRestore(); }
});

test.each(["preferences", "user"])("retries %s lookup failures before claiming", async dependency => {
  if (dependency === "preferences") preferences.findByUserId.mockRejectedValueOnce(new Error("unavailable"));
  else notifier.invoke.mockRejectedValueOnce(new Error("unavailable"));
  expect((await service.deliver(event))[0].status).toBe("FAILED");
  expect(repository.createAlertIfMissing.mock.calls.some(([row]) => row.recipient_user_id === "host")).toBe(dependency === "user");
  expect((await service.deliver(event))[0].status).toBe("SENT");
});

test("recipient lookup failure differs from no recipients", async () => {
  recipients.resolve.mockRejectedValue(new Error("unavailable"));
  expect(await service.deliver(event)).toEqual([{ status: "FAILED" }]);
});

test("manager low-rating email ignores owner opt-out", async () => {
  preferences.findByUserId.mockResolvedValue({ preferences: JSON.stringify({
    owner_negative_review: false, manager_low_review: { email: true, inApp: false },
  }) });
  expect(await service.deliver({ ...event, type: "LOW_RATING" })).toEqual([
    { recipient: "host", status: "EMAIL_DISABLED" }, { recipient: "manager", status: "SENT" },
  ]);
  expect(repository.createAlertIfMissing).toHaveBeenCalledWith(expect.objectContaining({
    recipient_user_id: "manager", status: "DISMISSED",
  }));
});

test("real rule candidates carry rating into email", async () => {
  const candidate = ReviewAlertRules.lowRating({ review: { id: "r1", host_id: "host", property_id: "p1",
    status: "PUBLISHED", publication_status: "PUBLISHED", review_type: "GUEST_TO_PROPERTY", overall_rating: 2 },
    publishedAt: event.eventTimestamp });
  await service.deliver(candidate);
  expect(notifier.invoke.mock.calls[1][1].body.body).toContain("Guest rating: 2/5");
});


test("trusted trend averages reach declining-rating email", async () => {
  const candidate = ReviewAlertRules.decliningRating({
    trend: { property_id: "p1", trend_status: "DECLINING", previous_average_rating: 4, current_average_rating: 2 },
    recipientUserId: "host", previousStart: event.eventTimestamp - 2000,
    currentStart: event.eventTimestamp - 1000, endExclusive: event.eventTimestamp,
  });
  await service.deliver(candidate);
  expect(notifier.invoke.mock.calls[1][1].body.body).toContain(
    "Previous average rating: 4.0/5\nCurrent average rating: 2.0/5");
});

test("rounds trend averages only for email display", async () => {
  const candidate = ReviewAlertRules.decliningRating({
    trend: { property_id: "p1", trend_status: "DECLINING",
      previous_average_rating: 4.666666666666667, current_average_rating: 3.123456789 },
    recipientUserId: "host", previousStart: event.eventTimestamp - 2000,
    currentStart: event.eventTimestamp - 1000, endExclusive: event.eventTimestamp,
  });
  await service.deliver(candidate);
  const email = notifier.invoke.mock.calls.find(([name]) => name === "EmailNotificationService")[1].body.body;
  expect(email).toContain("Previous average rating: 4.7/5\nCurrent average rating: 3.1/5");
  expect(email).not.toContain("4.666666666666667");
  expect(candidate.previousRating).toBe(4.666666666666667);
  expect(candidate.currentRating).toBe(3.123456789);
});

test("missing email still persists an in-app alert and can send on a later retry", async () => {
  notifier.invoke.mockResolvedValueOnce([]);
  expect((await service.deliver(event))[0]).toEqual({ recipient: "host", status: "EMAIL_UNAVAILABLE" });
  expect(repository.createAlertIfMissing).toHaveBeenCalledWith(expect.objectContaining({ recipient_user_id: "host", status: "UNREAD" }));
  expect(repository.claimEmailForAlert.mock.calls.some(([recipient]) => recipient === "host")).toBe(false);
  expect((await service.deliver(event))[0]).toEqual({ recipient: "host", status: "SENT" });
});

test("email claim failure preserves the in-app alert and prevents email sending", async () => {
  repository.claimEmailForAlert.mockRejectedValue(new Error("unavailable"));
  expect((await service.deliver(event)).every(row => row.status === "FAILED")).toBe(true);
  expect(repository.createAlertIfMissing).toHaveBeenCalledTimes(2);
  expect(notifier.invoke.mock.calls.some(([name]) => name === "EmailNotificationService")).toBe(false);
});

test.each([false, { email: false }])("email opt-out %p cancels an event across later opt-in", async setting => {
  preferences.findByUserId.mockResolvedValue({ preferences: JSON.stringify({ manager_review_received: setting }) });
  expect((await service.deliver(event)).find(row => row.recipient === "manager").status).toBe("EMAIL_DISABLED");
  expect(repository.createAlertIfMissing).toHaveBeenCalledWith(expect.objectContaining({ recipient_user_id: "manager", email_pending: false }));
  preferences.findByUserId.mockResolvedValue(null);
  expect((await service.deliver(event)).find(row => row.recipient === "manager").status).toBe("DUPLICATE");
  expect(notifier.invoke.mock.calls.filter(([name]) => name === "EmailNotificationService")).toHaveLength(1);
});

test("opting out also cancels a previous pending email lookup", async () => {
  const lowEvent = { ...event, type: "LOW_RATING" };
  notifier.invoke.mockResolvedValueOnce([]);
  expect((await service.deliver(lowEvent))[0].status).toBe("EMAIL_UNAVAILABLE");
  preferences.findByUserId.mockResolvedValue({ preferences: JSON.stringify({ owner_negative_review: false }) });
  expect((await service.deliver(lowEvent))[0].status).toBe("EMAIL_DISABLED");
  preferences.findByUserId.mockResolvedValue(null);
  expect((await service.deliver(lowEvent))[0].status).toBe("DUPLICATE");
});
