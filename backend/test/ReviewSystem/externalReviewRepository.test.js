import Database from "database";
import { ExternalReviewRepository } from "../../functions/ReviewSystem/data/externalReviewRepository.js";
import { CreateExternalReview20261217 } from "../../ORM/migrations/20261217_create_external_review.js";

jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));

const scope = { propertyId: "property-a", hostId: "host-a" };
const key = { provider: "CHANNEX", provider_review_id: "review-a" };
const review = { ...key, ota_source: "AIRBNB", original_score: 9.125, original_max_score: 10 };
let database;
let repository;

beforeEach(() => {
  database = { options: { schema: "test" }, query: jest.fn().mockResolvedValue([]) };
  Database.getInstance.mockResolvedValue(database);
  repository = new ExternalReviewRepository();
});

test("inserts a scoped review with original scores and unresolved relationships", async () => {
  const inserted = { ...review, property_id: scope.propertyId, host_id: scope.hostId, booking_id: null, guest_id: null };
  database.query.mockResolvedValue([inserted]);
  await expect(repository.create(scope, review)).resolves.toEqual(inserted);
  const [[sql, values]] = database.query.mock.calls;
  expect(sql).toContain('INSERT INTO "test".external_review');
  expect(sql).toContain("ON CONFLICT (property_id, provider, provider_review_id) DO NOTHING");
  expect(sql).toContain('EXISTS (SELECT 1 FROM "test".property p WHERE p.id = $1 AND p.hostid = $4)');
  expect(values).toEqual([
    "property-a", "CHANNEX", "review-a", "host-a", "AIRBNB", null, null, null,
    null, null, 9.125, 10, null, null, null, null, null, null,
  ]);
  expect(sql).not.toMatch(/\bbooking_id\b|\bguest_id\b/);
});

test("finds by provider identity and both access scopes", async () => {
  database.options.schema = "main";
  database.query.mockResolvedValue([review]);
  await expect(repository.findByIdentity(scope, key)).resolves.toEqual(review);
  expect(database.query).toHaveBeenCalledWith(
    expect.stringContaining('FROM "main".external_review r WHERE r.property_id = $1 AND r.provider = $2 AND r.provider_review_id = $3 AND r.host_id = $4'),
    ["property-a", "CHANNEX", "review-a", "host-a"]
  );
});

test("updates a snapshot and unwraps the TypeORM UPDATE tuple", async () => {
  const changed = { ...review, ota_source: "BOOKING_COM", original_score: 4.5, original_max_score: 5 };
  database.query.mockResolvedValue([[changed], 1]);
  await expect(repository.update(scope, changed)).resolves.toEqual(changed);
  const [[sql, parameters]] = database.query.mock.calls;
  expect(sql).toContain('UPDATE "test".external_review r SET ota_source = $5');
  expect(sql).toContain("r.property_id = $1 AND r.provider = $2 AND r.provider_review_id = $3 AND r.host_id = $4");
  expect(sql).toContain("p.id = $1 AND p.hostid = $4");
  expect(sql).toContain("$14::timestamptz >= r.provider_updated_at");
  expect(parameters.slice(4, 12)).toEqual(["BOOKING_COM", null, null, null, null, null, 4.5, 5]);
});

test("retries a concurrent DSQL conflict with the same atomic upsert", async () => {
  const stored = { ...review, ota_source: "EXPEDIA" };
  database.query
    .mockRejectedValueOnce(Object.assign(new Error("concurrent write"), { code: "40001" }))
    .mockResolvedValue([stored]);
  const duplicate = () => repository.upsert(scope, stored);
  await expect(Promise.all([duplicate(), duplicate()])).resolves.toEqual([stored, stored]);
  expect(database.query).toHaveBeenCalledTimes(3);
  const [[sql, params]] = database.query.mock.calls;
  expect(sql).toContain("ON CONFLICT (property_id, provider, provider_review_id) DO UPDATE");
  expect(sql).toContain("WHERE r.host_id = EXCLUDED.host_id");
  expect(sql).toContain("EXCLUDED.provider_updated_at >= r.provider_updated_at");
  expect(database.query.mock.calls).toEqual([[sql, params], [sql, params], [sql, params]]);
});

test("returns null for a duplicate create or an inaccessible identity", async () => {
  await expect(repository.create(scope, review)).resolves.toBeNull();
  const foreignScope = { propertyId: "property-b", hostId: "host-b" };
  await expect(repository.findByIdentity(foreignScope, key)).resolves.toBeNull();
  await expect(repository.upsert(foreignScope, review)).resolves.toBeNull();
  database.query.mockResolvedValue([[], 0]);
  await expect(repository.update(foreignScope, review)).resolves.toBeNull();
  expect(database.query.mock.calls.slice(1).every(([sql, params]) =>
    sql.includes("p.id = $1 AND p.hostid = $4") && params[0] === "property-b" && params[3] === "host-b")).toBe(true);
});

test.each([
  { provider: "channex" },
  { provider_review_id: " " },
  { provider_reservation_id: "line\nbreak" },
  { original_score: 11 },
  { original_max_score: 0 },
])("rejects invalid provider data before a query %#", async (changes) => {
  await expect(repository.upsert(scope, { ...review, ...changes })).rejects.toMatchObject({ statusCode: 400 });
  expect(database.query).not.toHaveBeenCalled();
});

test("stores selected metadata and nullable provider fields", async () => {
  await repository.upsert(scope, {
    ...review, provider_metadata: { tags: ["clean"] }, is_hidden: false,
    provider_reservation_id: "00123", provider_booking_id: "provider-booking", provider_channel_id: "channel",
  });
  const [[, params]] = database.query.mock.calls;
  expect(params.slice(5, 8)).toEqual(["00123", "provider-booking", "channel"]);
  expect(params.slice(14)).toEqual([null, false, null, '{"tags":["clean"]}']);
});

test("migration adds only external review tables and composite primary indexes", async () => {
  const migration = new CreateExternalReview20261217();
  const queryRunner = { query: jest.fn() };
  expect(migration.transaction).toBe(false);
  await migration.up(queryRunner);
  expect(queryRunner.query).toHaveBeenCalledTimes(2);
  for (const [index, schema] of ["test", "main"].entries()) {
    const [sql] = queryRunner.query.mock.calls[index];
    expect(sql).toContain(`CREATE TABLE IF NOT EXISTS ${schema}.external_review`);
    expect(sql).toContain("PRIMARY KEY (property_id, provider, provider_review_id)");
    expect(sql).toContain("original_score NUMERIC(650, 340)");
    expect(sql).not.toMatch(/\b(ALTER|UPDATE|INSERT|DELETE)\b/);
  }
  await expect(migration.up({ ...queryRunner, isTransactionActive: true })).rejects.toThrow("autocommit");
  expect(queryRunner.query).toHaveBeenCalledTimes(2);
});
