import { randomUUID } from "node:crypto";
import Database from "database";
import { Owner_Statement_Snapshot } from "database/models/Owner_Statement_Snapshot";
import { Property_Owner } from "database/models/Property_Owner";
import { Property_Owner_Property } from "database/models/Property_Owner_Property";
import { IsNull, LessThan, MoreThan } from "typeorm";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import { ConflictException } from "../util/exception/conflictException.js";
import { NotFoundException } from "../util/exception/notFoundException.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const requireNonEmptyString = (value, field, maxLength = Number.MAX_SAFE_INTEGER) => {
  if (
    typeof value !== "string" ||
    value.trim() === "" ||
    value !== value.trim() ||
    value.length > maxLength
  ) {
    throw new TypeError(`${field} must be a non-empty string of at most ${maxLength} characters.`);
  }
};

const validateSnapshot = (snapshot) => {
  if (!isPlainObject(snapshot) || snapshot.snapshotType !== "owner-statement-draft" || snapshot.status !== "draft") {
    throw new TypeError("Only a valid owner-statement draft can be persisted.");
  }
  if (typeof snapshot.ownerId !== "string" || !UUID_PATTERN.test(snapshot.ownerId)) {
    throw new TypeError("snapshot.ownerId must be a UUID.");
  }
  if (
    !isPlainObject(snapshot.period) ||
    !Number.isSafeInteger(snapshot.period.startMs) ||
    !Number.isSafeInteger(snapshot.period.endMs) ||
    snapshot.period.startMs < 0 ||
    snapshot.period.endMs <= snapshot.period.startMs
  ) {
    throw new TypeError("snapshot.period must be a valid half-open reporting period.");
  }
  if (typeof snapshot.currency !== "string" || !/^[A-Z]{3}$/.test(snapshot.currency)) {
    throw new TypeError("snapshot.currency must be an uppercase ISO 4217 code.");
  }
  requireNonEmptyString(snapshot.policyVersion, "snapshot.policyVersion", 100);
  if (!Number.isSafeInteger(snapshot.snapshotVersion) || snapshot.snapshotVersion < 1) {
    throw new TypeError("snapshot.snapshotVersion must be a positive integer.");
  }
  if (!Number.isSafeInteger(snapshot.generatedAtMs) || snapshot.generatedAtMs < 0) {
    throw new TypeError("snapshot.generatedAtMs must be a non-negative integer timestamp.");
  }
  if (!Array.isArray(snapshot.lines) || !isPlainObject(snapshot.totals)) {
    throw new TypeError("snapshot.lines and snapshot.totals are required.");
  }
};

const comparePropertyIds = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

const normalizePropertyIds = (propertyIds) => {
  if (!Array.isArray(propertyIds) || propertyIds.length === 0) {
    throw new TypeError("At least one property id must be included in the statement scope.");
  }
  if (propertyIds.some((id) => typeof id !== "string" || id.trim() === "" || id !== id.trim())) {
    throw new TypeError("Every property id must be a non-empty trimmed string.");
  }
  const normalized = [...new Set(propertyIds)].sort(comparePropertyIds);
  if (normalized.length !== propertyIds.length) {
    throw new TypeError("Property ids must be unique.");
  }
  return normalized;
};

const freezeDeep = (value) => {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freezeDeep);
  }
  return value;
};

const parseJson = (value, field) => {
  try {
    return JSON.parse(value);
  } catch {
    throw new TypeError(`Stored ${field} is not valid JSON.`);
  }
};

const toSnapshotRecord = (record) => ({
  id: record.id,
  hostId: record.host_id,
  ownerId: record.owner_id,
  propertyIds: parseJson(record.property_scope, "property scope"),
  period: { startMs: record.period_start_ms, endMs: record.period_end_ms },
  currency: record.currency,
  policyVersion: record.policy_version,
  snapshotType: record.snapshot_type,
  snapshotVersion: record.snapshot_version,
  status: record.status,
  idempotencyKey: record.idempotency_key,
  generatedAtMs: record.generated_at_ms,
  createdAt: record.created_at,
  snapshot: freezeDeep(parseJson(record.snapshot_data, "snapshot payload")),
});

const isUniqueViolation = (error) =>
  error?.code === "23505" || error?.driverError?.code === "23505";

export class OwnerStatementSnapshotRepository {
  constructor({ clock = Date.now } = {}) {
    this.clock = clock;
  }

  async createSnapshot({ hostId, idempotencyKey, propertyIds, warnings = [], snapshot }) {
    requireNonEmptyString(hostId, "hostId", 255);
    requireNonEmptyString(idempotencyKey, "idempotencyKey", 255);
    validateSnapshot(snapshot);
    if (!Array.isArray(warnings)) {
      throw new TypeError("warnings must be an array.");
    }
    const normalizedPropertyIds = normalizePropertyIds(propertyIds);
    const snapshotPayload = {
      ...snapshot,
      propertyIds: normalizedPropertyIds,
      warnings,
    };
    let snapshotData;
    try {
      snapshotData = JSON.stringify(snapshotPayload);
    } catch {
      throw new TypeError("The snapshot payload must be JSON serializable.");
    }
    if (typeof snapshotData !== "string") {
      throw new TypeError("The snapshot payload must be JSON serializable.");
    }
    const propertyScope = JSON.stringify(normalizedPropertyIds);
    const createdAt = this.clock();
    if (!Number.isSafeInteger(createdAt) || createdAt < 0) {
      throw new TypeError("The snapshot repository clock must return a non-negative integer timestamp.");
    }

    const dataSource = await Database.getInstance();
    const owner = await dataSource.getRepository(Property_Owner).findOne({
      select: { id: true, host_id: true },
      where: { id: snapshot.ownerId, host_id: hostId },
    });
    if (!owner) {
      throw new NotFoundException("Owner or property scope not found.");
    }

    const assignments = await dataSource.getRepository(Property_Owner_Property).find({
      where: [
        {
          owner_id: snapshot.ownerId,
          host_id: hostId,
          effective_from: LessThan(snapshot.period.endMs),
          effective_to: IsNull(),
        },
        {
          owner_id: snapshot.ownerId,
          host_id: hostId,
          effective_from: LessThan(snapshot.period.endMs),
          effective_to: MoreThan(snapshot.period.startMs),
        },
      ],
    });
    const assignedPropertyIds = new Set(assignments.map((assignment) => assignment.property_id));
    if (normalizedPropertyIds.some((propertyId) => !assignedPropertyIds.has(propertyId))) {
      throw new NotFoundException("Owner or property scope not found.");
    }

    const record = {
      id: randomUUID(),
      host_id: hostId,
      owner_id: snapshot.ownerId,
      property_scope: propertyScope,
      period_start_ms: snapshot.period.startMs,
      period_end_ms: snapshot.period.endMs,
      currency: snapshot.currency,
      policy_version: snapshot.policyVersion,
      snapshot_type: snapshot.snapshotType,
      snapshot_version: snapshot.snapshotVersion,
      status: snapshot.status,
      idempotency_key: idempotencyKey,
      snapshot_data: snapshotData,
      generated_at_ms: snapshot.generatedAtMs,
      created_at: createdAt,
    };
    const snapshots = dataSource.getRepository(Owner_Statement_Snapshot);

    try {
      await withDsqlRetry(() => snapshots.insert(record));
      return { ...toSnapshotRecord(record), created: true };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }
      const existing = await snapshots.findOne({ where: { host_id: hostId, idempotency_key: idempotencyKey } });
      if (!existing) {
        throw error;
      }
      if (
        existing.owner_id !== record.owner_id ||
        existing.property_scope !== record.property_scope ||
        existing.snapshot_data !== record.snapshot_data
      ) {
        throw new ConflictException("This idempotency key was already used for a different owner statement snapshot.");
      }
      return { ...toSnapshotRecord(existing), created: false };
    }
  }

  async findSnapshotById({ snapshotId, hostId }) {
    requireNonEmptyString(hostId, "hostId", 255);
    if (typeof snapshotId !== "string" || !UUID_PATTERN.test(snapshotId)) {
      throw new TypeError("snapshotId must be a UUID.");
    }
    const dataSource = await Database.getInstance();
    const record = await dataSource
      .getRepository(Owner_Statement_Snapshot)
      .findOne({ where: { id: snapshotId, host_id: hostId } });
    return record ? toSnapshotRecord(record) : null;
  }
}
