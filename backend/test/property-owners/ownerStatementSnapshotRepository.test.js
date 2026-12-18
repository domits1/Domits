jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const { Owner_Statement_Snapshot } = require("database/models/Owner_Statement_Snapshot");
const { Property_Owner } = require("database/models/Property_Owner");
const { Property_Owner_Property } = require("database/models/Property_Owner_Property");
const { OwnerStatementSnapshotRepository } = require("../../functions/property-owners/data/ownerStatementSnapshotRepository.js");
const { ConflictException } = require("../../functions/property-owners/util/exception/conflictException.js");
const { BadRequestException } = require("../../functions/property-owners/util/exception/badRequestException.js");
const { NotFoundException } = require("../../functions/property-owners/util/exception/notFoundException.js");

const HOST_ID = "host-1";
const OWNER_ID = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const SNAPSHOT_ID = "4f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
const PERIOD = { startMs: 1000, endMs: 2000 };
const DRAFT = {
  snapshotType: "owner-statement-draft",
  snapshotVersion: 1,
  ownerId: OWNER_ID,
  period: PERIOD,
  currency: "EUR",
  fractionDigits: 2,
  policyVersion: "policy-v1",
  generatedAtMs: 3000,
  lines: [],
  totals: { incomeMinorUnits: "0", deductionsMinorUnits: "0", netMinorUnits: "0" },
  status: "draft",
};

const storedRecord = (overrides = {}) => {
  const snapshot = { ...DRAFT, propertyIds: ["property-1"], warnings: [] };
  return {
    id: SNAPSHOT_ID,
    host_id: HOST_ID,
    owner_id: OWNER_ID,
    property_scope: JSON.stringify(["property-1"]),
    period_start_ms: PERIOD.startMs,
    period_end_ms: PERIOD.endMs,
    currency: "EUR",
    policy_version: "policy-v1",
    snapshot_type: "owner-statement-draft",
    snapshot_version: 1,
    status: "draft",
    idempotency_key: "request-1",
    snapshot_data: JSON.stringify(snapshot),
    generated_at_ms: 3000,
    created_at: 4000,
    ...overrides,
  };
};

const createDataSource = ({ owner = { id: OWNER_ID, host_id: HOST_ID }, assignments = [{ owner_id: OWNER_ID, host_id: HOST_ID, property_id: "property-1" }], existing = null } = {}) => {
  const ownerRepository = { findOne: jest.fn().mockResolvedValue(owner) };
  const assignmentRepository = { find: jest.fn().mockResolvedValue(assignments) };
  const snapshotRepository = {
    insert: jest.fn().mockResolvedValue({}),
    findOne: jest.fn().mockResolvedValue(existing),
  };
  const repositories = new Map([
    [Property_Owner, ownerRepository],
    [Property_Owner_Property, assignmentRepository],
    [Owner_Statement_Snapshot, snapshotRepository],
  ]);
  Database.getInstance.mockResolvedValue({ getRepository: jest.fn((entity) => repositories.get(entity)) });
  return { ownerRepository, assignmentRepository, snapshotRepository };
};

const createArgs = (overrides = {}) => ({
  hostId: HOST_ID,
  idempotencyKey: "request-1",
  propertyIds: ["property-1"],
  warnings: [],
  snapshot: DRAFT,
  ...overrides,
});

beforeEach(() => {
  Database.getInstance.mockReset();
});

describe("OwnerStatementSnapshotRepository.createSnapshot", () => {
  test("stores an immutable draft with the owner, property scope, period, currency and policy version", async () => {
    const { ownerRepository, assignmentRepository, snapshotRepository } = createDataSource();
    const repository = new OwnerStatementSnapshotRepository({ clock: () => 4000 });

    const result = await repository.createSnapshot(createArgs());

    expect(result).toMatchObject({
      ownerId: OWNER_ID,
      hostId: HOST_ID,
      propertyIds: ["property-1"],
      period: PERIOD,
      currency: "EUR",
      policyVersion: "policy-v1",
      status: "draft",
      created: true,
    });
    expect(Object.isFrozen(result.snapshot)).toBe(true);
    expect(snapshotRepository.insert).toHaveBeenCalledWith(expect.objectContaining({
      owner_id: OWNER_ID,
      host_id: HOST_ID,
      property_scope: JSON.stringify(["property-1"]),
      period_start_ms: PERIOD.startMs,
      period_end_ms: PERIOD.endMs,
      snapshot_data: JSON.stringify({ ...DRAFT, propertyIds: ["property-1"], warnings: [] }),
    }));
    expect(ownerRepository.findOne).toHaveBeenCalledWith({
      select: { id: true, host_id: true },
      where: { id: OWNER_ID, host_id: HOST_ID },
    });
    const assignmentWhere = assignmentRepository.find.mock.calls[0][0].where;
    expect(assignmentWhere).toHaveLength(2);
    assignmentWhere.forEach((branch) => {
      expect(branch.owner_id).toBe(OWNER_ID);
      expect(branch.host_id).toBe(HOST_ID);
    });
  });

  test("normalizes the property scope order before persistence", async () => {
    const { snapshotRepository } = createDataSource({
      assignments: [
        { owner_id: OWNER_ID, host_id: HOST_ID, property_id: "property-1" },
        { owner_id: OWNER_ID, host_id: HOST_ID, property_id: "property-2" },
      ],
    });
    const repository = new OwnerStatementSnapshotRepository({ clock: () => 4000 });

    const result = await repository.createSnapshot(createArgs({ propertyIds: ["property-2", "property-1"] }));

    expect(result.propertyIds).toEqual(["property-1", "property-2"]);
    expect(snapshotRepository.insert.mock.calls[0][0].property_scope).toBe(JSON.stringify(["property-1", "property-2"]));
  });

  test("returns the existing snapshot for an identical idempotent retry", async () => {
    const existing = storedRecord();
    const { snapshotRepository } = createDataSource({ existing });
    snapshotRepository.insert.mockRejectedValueOnce({ code: "23505" });
    const repository = new OwnerStatementSnapshotRepository({ clock: () => 5000 });

    const result = await repository.createSnapshot(createArgs({ snapshot: { ...DRAFT, generatedAtMs: 4000 } }));

    expect(result.id).toBe(SNAPSHOT_ID);
    expect(result.created).toBe(false);
    expect(snapshotRepository.findOne).toHaveBeenCalledWith({
      where: { host_id: HOST_ID, idempotency_key: "request-1" },
    });
  });

  test("rejects reuse of an idempotency key with a different snapshot", async () => {
    const existing = storedRecord();
    const { snapshotRepository } = createDataSource({ existing });
    snapshotRepository.insert.mockRejectedValueOnce({ code: "23505" });
    const repository = new OwnerStatementSnapshotRepository({ clock: () => 5000 });

    await expect(repository.createSnapshot(createArgs({
      snapshot: { ...DRAFT, totals: { incomeMinorUnits: "1", deductionsMinorUnits: "0", netMinorUnits: "1" } },
    }))).rejects.toBeInstanceOf(ConflictException);
  });

  test("does not accept a property outside the owner's reporting-period scope", async () => {
    const { snapshotRepository } = createDataSource({ assignments: [] });
    const repository = new OwnerStatementSnapshotRepository({ clock: () => 4000 });

    await expect(repository.createSnapshot(createArgs())).rejects.toBeInstanceOf(NotFoundException);
    expect(snapshotRepository.insert).not.toHaveBeenCalled();
  });

  test("does not expose an owner from another host", async () => {
    const { snapshotRepository } = createDataSource({ owner: null });
    const repository = new OwnerStatementSnapshotRepository({ clock: () => 4000 });

    await expect(repository.createSnapshot(createArgs())).rejects.toBeInstanceOf(NotFoundException);
    expect(snapshotRepository.insert).not.toHaveBeenCalled();
  });

  test("rejects invalid snapshots and idempotency keys before touching the database", async () => {
    const repository = new OwnerStatementSnapshotRepository();

    await expect(repository.createSnapshot(createArgs({ idempotencyKey: " " }))).rejects.toThrow("idempotencyKey");
    await expect(repository.createSnapshot(createArgs({ snapshot: { ...DRAFT, status: "approved" } }))).rejects.toThrow("draft");
    expect(Database.getInstance).not.toHaveBeenCalled();
  });

  test("reads a snapshot by id and host together", async () => {
    const existing = storedRecord();
    const { snapshotRepository } = createDataSource();
    snapshotRepository.findOne.mockResolvedValue(existing);
    const repository = new OwnerStatementSnapshotRepository();

    const result = await repository.findSnapshotById({ snapshotId: SNAPSHOT_ID, hostId: HOST_ID });

    expect(result.id).toBe(SNAPSHOT_ID);
    expect(result.snapshot.totals.netMinorUnits).toBe("0");
    expect(snapshotRepository.findOne).toHaveBeenCalledWith({ where: { id: SNAPSHOT_ID, host_id: HOST_ID } });
  });

  test("rejects a malformed snapshot id as a client error", async () => {
    const repository = new OwnerStatementSnapshotRepository();

    await expect(repository.findSnapshotById({ snapshotId: "not-a-uuid", hostId: HOST_ID }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(Database.getInstance).not.toHaveBeenCalled();
  });

  test("returns null when the host does not own the requested snapshot", async () => {
    const { snapshotRepository } = createDataSource();
    snapshotRepository.findOne.mockResolvedValue(null);
    const repository = new OwnerStatementSnapshotRepository();

    await expect(repository.findSnapshotById({ snapshotId: SNAPSHOT_ID, hostId: HOST_ID })).resolves.toBeNull();
    expect(snapshotRepository.findOne).toHaveBeenCalledWith({ where: { id: SNAPSHOT_ID, host_id: HOST_ID } });
  });
});
