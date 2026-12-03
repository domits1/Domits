jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { DataSource, SelectQueryBuilder } from "typeorm";
import { Booking } from "database/models/Booking";
import { Review } from "database/models/Review";
import { Review_Request } from "database/models/Review_Request";
import { BookingAutomationOutbox } from "database/models/automation/BookingAutomationOutbox";
import { ReservationReviewService, RESERVATION_REVIEW_TYPE as type, REVIEW_INVITATION_DELAY_MS as delay } from "../../functions/ReviewSystem/business/service/reservationReviewService.js";
import { ReviewRepository } from "../../functions/ReviewSystem/data/reviewRepository.js";
import { ReviewService } from "../../functions/ReviewSystem/business/service/reviewService.js";
import { buildReservationReviewEmail } from "../../functions/ReviewSystem/business/service/reviewInvitationEmail.js";
const confirmedAt = 1800000000000;
const booking = { id: "b1", guestid: "12345678-1234-1234-1234-123456789abc", hostid: "h1", property_id: "p1", status: "Paid", departuredate: confirmedAt + 86400000 };
let now, repository, notifier, service, requests;
beforeEach(() => {
  now = confirmedAt;
  requests = new Map();
  repository = {
    findReservationReviewEvents: jest.fn().mockResolvedValue([{ bookingId: booking.id, occurredAt: confirmedAt }]),
    findBookingById: jest.fn(async () => ({ ...booking })),
    findReviewByBookingTypeAndReviewer: jest.fn().mockResolvedValue(null),
    scheduleReservationReview: jest.fn(async request => { if (!requests.has(request.bookingId)) requests.set(request.bookingId, request); }),
    findDueReservationReviews: jest.fn(async () => [...requests.values()].filter(r => r.status === "OPEN" && r.nextSendAt <= now)),
    claimReservationReview: jest.fn(async request => { if (request.status !== "OPEN") return false; request.status = "SENDING"; return true; }),
    finishReviewRequest: jest.fn(async (id, status) => { [...requests.values()].find(r => r.id === id).status = status; }),
  };
  notifier = { send: jest.fn() };
  service = new ReservationReviewService({ repository, notifier, now: () => now });
});
test("confirmation persists the exact UTC deadline; duplicate events preserve it across restarts", async () => {
  await service.process();
  const first = requests.get("b1");
  expect(first).toMatchObject({ requestedAt: confirmedAt, nextSendAt: confirmedAt + 10800000, reviewType: type });
  now += 1000;
  await new ReservationReviewService({ repository, notifier, now: () => now }).process();
  expect(requests.get("b1")).toBe(first);
  expect(notifier.send).not.toHaveBeenCalled();
});
test("never sends early, sends when due, and never sends twice", async () => {
  await service.process();
  now += delay - 1;
  await service.process();
  expect(notifier.send).not.toHaveBeenCalled();
  now++;
  await Promise.all([service.process(), service.process()]);
  await service.process();
  expect(notifier.send).toHaveBeenCalledTimes(1);
  expect(notifier.send).toHaveBeenCalledWith(booking, undefined, type);
});
test("mixed backlogs reserve Lambda time for both invitation flows", async () => {
  now += delay;
  let remaining = 120000;
  repository.findReservationReviewEvents.mockResolvedValue([]);
  for (let i = 0; i < 8; i++) requests.set(`b${i}`, { id: `r${i}`, bookingId: `b${i}`,
    guestId: booking.guestid, hostId: booking.hostid, propertyId: booking.property_id,
    status: "OPEN", nextSendAt: now, sendCount: 0 });
  const stay = { ...booking, id: "stay", departuredate: now - 1 };
  repository.findBookingById.mockImplementation(async id => ({ ...stay, id }));
  repository.getReviewSchedule = jest.fn().mockResolvedValue({ enabled: true, delayHours: 0 });
  repository.findReviewRequestCandidates = jest.fn().mockResolvedValue([stay]);
  repository.claimReviewRequest = jest.fn().mockResolvedValue({ id: "checkout", sendCount: 1 });
  repository.finishReviewRequest = jest.fn();
  notifier.send.mockImplementation(async () => { remaining -= 20000; });
  const log = jest.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const result = await new ReviewService({ repository, notifier, now: () => now })
      .processReviewRequests({ getRemainingTimeInMillis: () => remaining });
    expect(notifier.send.mock.calls.some(call => call[2] === type)).toBe(true);
    expect(result).toEqual([{ bookingId: "stay", requestId: "checkout", status: "SENT" }]);
  } finally { log.mockRestore(); }
});
test.each(["Cancelled", "Failed", "Pending", "Inquiry", "Incomplete"])("does not schedule %s bookings", async status => {
  repository.findBookingById.mockResolvedValue({ ...booking, status });
  await service.process();
  expect(requests.size).toBe(0);
});
test.each(["cancelled", "other guest", "reviewed", "deleted"])("rechecks %s reservations before sending", async reason => {
  await service.process();
  now += delay;
  if (reason === "cancelled") repository.findBookingById.mockResolvedValue({ ...booking, status: "Cancelled" });
  if (reason === "other guest") repository.findBookingById.mockResolvedValue({ ...booking, guestid: "other" });
  if (reason === "deleted") repository.findBookingById.mockResolvedValue(null);
  if (reason === "reviewed") repository.findReviewByBookingTypeAndReviewer.mockResolvedValue({ id: "review" });
  await service.process();
  expect(notifier.send).not.toHaveBeenCalled();
  expect(requests.get("b1").status).toBe("CANCELLED");
});
test("already submitted feedback prevents scheduling", async () => {
  repository.findReviewByBookingTypeAndReviewer.mockResolvedValue({ id: "review" });
  await service.process();
  expect(requests.size).toBe(0);
});
test.each([[true, "OPEN"], [false, "FAILED"]])("delivery failure safeToRetry=%s uses existing retry policy", async (safeToRetry, status) => {
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    await service.process(); now += delay;
    notifier.send.mockRejectedValue(Object.assign(new Error("unavailable"), { safeToRetry }));
    await expect(service.process()).resolves.toBeUndefined();
    expect(requests.get("b1").status).toBe(status);
  } finally { log.mockRestore(); }
});
test("reservation reviews authenticate ownership and bypass checkout without becoming property ratings", async () => {
  repository.create = jest.fn(async record => record);
  const reviews = new ReviewService({ repository, now: () => now });
  const payload = { booking_id: "b1", review_type: type, overall_rating: 5, title: "Easy", public_review: "Simple booking" };
  await expect(reviews.createReview("intruder", payload)).rejects.toMatchObject({ statusCode: 403 });
  await expect(reviews.createReview(booking.guestid, payload)).resolves.toMatchObject({
    review_type: type, reviewee_user_id: null, status: "SUBMITTED", publication_status: "UNPUBLISHED", verification_status: "VERIFIED_RESERVATION" });
  await expect(reviews.createReview(booking.guestid, { ...payload, review_type: "GUEST_TO_PROPERTY" })).rejects.toMatchObject({ statusCode: 400 });
});
test("email escapes guest content and links to the authenticated reservation form over HTTPS", () => {
  const email = buildReservationReviewEmail({ booking, guestName: "<Guest>", frontendUrl: "https://domits.com" });
  expect(email.subject).toBe("How was your booking experience with Domits?");
  expect(email.html).toContain("&lt;Guest&gt;");
  expect(email.text).toContain("https://domits.com/review?bookingId=b1&reviewType=GUEST_TO_PLATFORM");
  expect(() => buildReservationReviewEmail({ booking, frontendUrl: "http://example.com" })).toThrow();
});
test("database insertion ignores duplicates and claim atomically checks due time, attempts, and unsent status", async () => {
  const builder = {};
  for (const method of ["insert", "values", "orIgnore", "update", "set", "where", "andWhere"]) builder[method] = jest.fn(() => builder);
  builder.execute = jest.fn().mockResolvedValue({ affected: 1 });
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ createQueryBuilder: () => builder }) });
  const real = new ReviewRepository();
  await real.scheduleReservationReview({ bookingId: "b1" });
  expect(builder.orIgnore).toHaveBeenCalled();
  expect(await real.claimReservationReview({ id: "r1", sendCount: 0 }, confirmedAt)).toBe(true);
  expect(builder.andWhere).toHaveBeenCalledWith("next_send_at <= :now AND expires_at > :now", { now: confirmedAt });
  expect(builder.andWhere).toHaveBeenCalledWith("claimed_at IS NULL AND last_sent_at IS NULL");
  builder.execute.mockResolvedValue({ affected: 0 });
  expect(await real.claimReservationReview({ id: "r1" }, confirmedAt)).toBe(false);
});

test("selects durable confirmation events independently of messaging processing and only due unsent invitations", async () => {
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Booking, Review, Review_Request, BookingAutomationOutbox] });
  await db.buildMetadatas();
  Database.getInstance.mockResolvedValue(db);
  const previous = process.env.REVIEW_REQUEST_START_AT;
  process.env.REVIEW_REQUEST_START_AT = String(confirmedAt - 1000);
  const select = jest.spyOn(SelectQueryBuilder.prototype, "getMany").mockResolvedValue([]);
  try {
    const real = new ReviewRepository();
    await real.findReservationReviewEvents(now);
    const events = select.mock.instances[0];
    expect(events.getQuery()).toContain('"event"."occurredat" >= :cutoff');
    expect(events.getQuery()).not.toContain('"event"."status" =');
    expect(events.getParameters()).toMatchObject({ eventType: "BOOKING_PAID", type, cutoff: confirmedAt - 1000 });
    await real.findDueReservationReviews(now);
    expect(select.mock.instances[1].getQuery()).toContain('"request"."next_send_at" <= :now');
    expect(select.mock.instances[1].getParameters()).toMatchObject({ type, open: "OPEN", now });
  } finally {
    select.mockRestore();
    if (previous === undefined) delete process.env.REVIEW_REQUEST_START_AT;
    else process.env.REVIEW_REQUEST_START_AT = previous;
  }
});
