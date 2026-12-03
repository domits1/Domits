jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { DataSource, IsNull } from "typeorm";
import { Review_Request } from "database/models/Review_Request";
import { Property } from "database/models/Property";
import { Team_Member } from "database/models/Team_Member";
import { ReviewRepository } from "../../functions/ReviewSystem/data/reviewRepository.js";
import { ReviewRequestSchedule20261022 } from "../../ORM/migrations/20261022_review_request_schedule.js";
import { ReviewService } from "../../functions/ReviewSystem/business/service/reviewService.js";
test("releases a claimed unsent invitation when its schedule is deferred", async () => {
  const update = jest.fn().mockResolvedValue({ affected: 1 });
  const getRepository = jest.fn().mockReturnValue({ update });
  Database.getInstance.mockResolvedValue({ getRepository });

  await expect(new ReviewRepository().releaseUnsentReviewRequest("request-1", 1800000000000))
    .resolves.toEqual({ affected: 1 });

  expect(getRepository).toHaveBeenCalledWith(Review_Request);
  expect(update).toHaveBeenCalledWith(
    { id: "request-1", status: "SENDING", lastSentAt: IsNull() },
    { status: "OPEN", claimedAt: null, updatedAt: 1800000000000 },
  );
});
test("authorizes ownership or active operations membership with property scope", async () => {
  const db = new DataSource({ type: "postgres", schema: "main", entities: [Property, Team_Member] });
  await db.buildMetadatas();
  const query = db.getRepository(Property).createQueryBuilder("property");
  jest.spyOn(query, "getOne").mockResolvedValue({ id: "p1" });
  jest.spyOn(db.getRepository(Property), "createQueryBuilder").mockReturnValue(query);
  Database.getInstance.mockResolvedValue(db);
  await new ReviewRepository().findScheduleManagedProperty("p1", "manager-sub");
  expect(query.getQuery()).toContain('"property"."hostid" = :userId OR "member"."id" IS NOT NULL');
  expect(query.getParameters()).toEqual({ propertyId: "p1", userId: "manager-sub", active: "active", role: "Property Operations Manager" });
});
test("migration installs defaults in both schemas", async () => {
  const runner = { query: jest.fn() };
  await new ReviewRequestSchedule20261022().up(runner);
  expect(new ReviewRequestSchedule20261022().transaction).toBe(false);
  expect(runner.query.mock.calls.map(([sql]) => sql)).toEqual(["test", "main"].flatMap(schema => [
    `ALTER TABLE ${schema}.property ADD COLUMN IF NOT EXISTS review_requests_enabled BOOLEAN`,
    `ALTER TABLE ${schema}.property ALTER COLUMN review_requests_enabled SET DEFAULT TRUE`,
    `ALTER TABLE ${schema}.property ADD COLUMN IF NOT EXISTS review_request_delay_hours INTEGER`,
    `ALTER TABLE ${schema}.property ALTER COLUMN review_request_delay_hours SET DEFAULT 0`,
  ]));
});

test.each(["up", "down"])("migration %s rejects a transaction before issuing DDL", async direction => {
  const runner = { isTransactionActive: true, query: jest.fn() };
  await expect(new ReviewRequestSchedule20261022()[direction](runner)).rejects.toThrow("autocommit");
  expect(runner.query).not.toHaveBeenCalled();
});

test.each([
  [null, null, true, 0, true],
  [false, null, false, 0, false],
  [null, 24, true, 24, false],
  [true, 0, true, 0, true],
])("legacy enabled=%s delay=%s preserves defaults and due behavior", async (enabled, delay, expectedEnabled, expectedDelay, due) => {
  const findOne = jest.fn().mockResolvedValue({ review_requests_enabled: enabled, review_request_delay_hours: delay });
  Database.getInstance.mockResolvedValue({ getRepository: () => ({ findOne }) });
  const repository = new ReviewRepository();
  await expect(repository.getReviewSchedule("p1")).resolves.toEqual({ enabled: expectedEnabled, delayHours: expectedDelay });
  const now = 1800000000000;
  const service = new ReviewService({ repository, now: () => now });
  await expect(service.isReviewRequestDue({ property_id: "p1", departuredate: now - 1000, status: "paid" })).resolves.toBe(due);
});
