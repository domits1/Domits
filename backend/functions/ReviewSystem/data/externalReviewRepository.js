import Database from "database";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import { BadRequestException } from "../util/exception/badRequestException.js";

const fields = [
  "ota_source", "provider_reservation_id", "provider_booking_id", "provider_channel_id",
  "guest_name", "content", "original_score", "original_max_score", "provider_created_at",
  "provider_updated_at", "is_replied", "is_hidden", "language", "provider_metadata",
];
const parameterTypes = new Map([["original_score", "numeric(650, 340)"], ["original_max_score", "numeric(650, 340)"],
  ["provider_created_at", "timestamptz"], ["provider_updated_at", "timestamptz"],
  ["is_replied", "boolean"], ["is_hidden", "boolean"], ["provider_metadata", "jsonb"]]);
const identity = ["property_id", "provider", "provider_review_id", "host_id"];
const predicates = identity.map((field, index) => `r.${field} = $${index + 1}`).join(" AND ");
const acceptsSnapshot = (updatedAt) =>
  `(r.provider_updated_at IS NULL OR ${updatedAt} >= r.provider_updated_at)`;
const ownership = (schema) =>
  `EXISTS (SELECT 1 FROM "${schema}".property p WHERE p.id = $1 AND p.hostid = $4)`;

const identifier = /^[\x21-\x7e]{1,255}$/;
const sourceCode = /^[A-Z][A-Z0-9_]{0,49}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const languageTag = /^[A-Za-z0-9-]{1,35}$/;
const matches = (pattern) => (value) => typeof value === "string" && pattern.test(value);
const text = (value) => typeof value === "string" && !value.includes("\0");
const number = Number.isFinite;
const boolean = (value) => typeof value === "boolean";

function required(value, valid, field) {
  if (!valid(value)) throw new BadRequestException(`Invalid external review ${field}.`);
  return value;
}

function optional(value, valid, field) {
  return value == null ? null : required(value, valid, field);
}

function key(scope, { provider, provider_review_id: reviewId }) {
  return [
    required(scope.propertyId, matches(identifier), "property ID"),
    required(provider, matches(sourceCode), "provider"),
    required(reviewId, matches(identifier), "provider review ID"),
    required(scope.hostId, matches(identifier), "host ID"),
  ];
}

function metadata(value) {
  if (value == null) return null;
  let json;
  try {
    if (typeof value === "object" && !Array.isArray(value)) json = JSON.stringify(value);
  } catch {
    // Reject circular and non-serializable metadata without exposing its contents.
  }
  return required(json, (item) => typeof item === "string" && item.startsWith("{") &&
    Buffer.byteLength(item) <= 64 * 1024, "provider metadata");
}

function snapshot(review) {
  const score = optional(review.original_score, number, "score");
  const max = optional(review.original_max_score, number, "maximum score");
  if ((score != null && (score < 0 || (max != null && score > max))) || (max != null && max <= 0)) {
    throw new BadRequestException("Invalid external review score scale.");
  }
  const validTimestamp = (value) => matches(timestamp)(value) && Number.isFinite(Date.parse(value));
  return [
    required(review.ota_source, matches(sourceCode), "OTA source"),
    optional(review.provider_reservation_id, matches(identifier), "provider reservation ID"),
    optional(review.provider_booking_id, matches(identifier), "provider booking ID"),
    optional(review.provider_channel_id, matches(identifier), "provider channel ID"),
    optional(review.guest_name, text, "guest name"),
    optional(review.content, text, "content"),
    score,
    max,
    optional(review.provider_created_at, validTimestamp, "provider creation timestamp"),
    optional(review.provider_updated_at, validTimestamp, "provider update timestamp"),
    optional(review.is_replied, boolean, "reply status"),
    optional(review.is_hidden, boolean, "hidden status"),
    optional(review.language, matches(languageTag), "language"),
    metadata(review.provider_metadata),
  ];
}

/** Internal review storage. Scope comes from the authenticated listing owner. */
export class ExternalReviewRepository {
  constructor(getDatabase = () => Database.getInstance()) {
    this.getDatabase = getDatabase;
  }

  async #query(params, sql, { update = false } = {}) {
    const database = await this.getDatabase();
    const schema = database.options.schema;
    if (schema !== "main" && schema !== "test") throw new Error("Unknown Review System schema.");
    const table = `"${schema}".external_review`;
    const statement = sql(table, ownership(schema));
    const result = await withDsqlRetry(() => database.query(statement, params));
    // TypeORM's Postgres runner returns [rows, count] for UPDATE, even with RETURNING.
    const rows = update ? result[0] : result;
    return rows[0] ?? null;
  }

  async findByIdentity(scope, reviewIdentity) {
    return this.#query(key(scope, reviewIdentity), (table, ownsProperty) =>
      `SELECT r.* FROM ${table} r WHERE ${predicates} AND ${ownsProperty}`);
  }

  async create(scope, review) {
    return this.#insert(scope, review, "DO NOTHING");
  }

  async update(scope, review) {
    return this.#query([...key(scope, review), ...snapshot(review)], (table, ownsProperty) => {
      const assignments = fields.map((field, index) => `${field} = $${index + 5}`).join(", ");
      return `UPDATE ${table} r SET ${assignments} WHERE ${predicates} AND ${ownsProperty}
        AND ${acceptsSnapshot("$14::timestamptz")} RETURNING r.*`;
    }, { update: true });
  }

  async upsert(scope, review) {
    const assignments = fields.map((field) => `${field} = EXCLUDED.${field}`).join(", ");
    return this.#insert(scope, review, `DO UPDATE SET ${assignments} WHERE r.host_id = EXCLUDED.host_id
      AND ${acceptsSnapshot("EXCLUDED.provider_updated_at")}`);
  }

  async #insert(scope, review, conflictAction) {
    const params = [...key(scope, review), ...snapshot(review)];
    const columns = [...identity, ...fields].join(", ");
    const values = [...identity, ...fields].map((field, index) =>
      `$${index + 1}::${parameterTypes.get(field) ?? "text"}`).join(", ");
    return this.#query(params, (table, ownsProperty) => `
      INSERT INTO ${table} AS r (${columns})
      SELECT ${values} WHERE ${ownsProperty}
      ON CONFLICT (property_id, provider, provider_review_id) ${conflictAction}
      RETURNING r.*
    `);
  }
}
