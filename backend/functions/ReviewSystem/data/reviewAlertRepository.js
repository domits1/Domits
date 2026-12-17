import { LessThan, Not } from "typeorm";
import { randomUUID } from "node:crypto";
import Database from "database";
import { Review_Alert } from "database/models/Review_Alert";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import { ALERT_TYPES, ADMIN_ALERT_TYPES, GUEST_ALERT_TYPES } from "../business/model/reviewAlertRules.js";

const STATUSES = ["UNREAD", "READ", "DISMISSED"];
function text(value, name) {
  if (typeof value !== "string" || !value.trim() || value.length > 255) throw new TypeError(`Invalid ${name}.`);
  return value;
}

// No existence check: PostgreSQL arbitrates simultaneous inserts using the unique constraint.
// Return true only for the worker that created the alert; duplicates preserve read/dismiss state.
export class ReviewAlertRepository {
  constructor({ getDatabase = () => Database.getInstance(), now = Date.now } = {}) {
    this.getDatabase = getDatabase;
    this.now = now;
  }

  async execute(operation) {
    const database = await this.getDatabase();
    return withDsqlRetry(() => operation(database.getRepository(Review_Alert)));
  }

  async createAlertIfMissing({ recipient_user_id, property_id, review_id = null, alert_type, event_key, status = "UNREAD", email_pending = true }) {
    text(recipient_user_id, "recipient"); text(property_id, "property"); text(event_key, "event key");
    if (review_id !== null) text(review_id, "review");
    if (!["UNREAD", "DISMISSED"].includes(status)) throw new TypeError("Invalid initial alert status.");
    if (typeof email_pending !== "boolean") throw new TypeError("Invalid pending email flag.");
    if (!Object.values({ ...ALERT_TYPES, ...ADMIN_ALERT_TYPES, ...GUEST_ALERT_TYPES }).includes(alert_type)) throw new TypeError("Invalid alert type.");
    const now = this.now();
    const row = { id: randomUUID(), recipient_user_id, property_id, review_id, alert_type, event_key,
      status, email_pending, created_at: now, updated_at: now };
    return this.execute(async (repository) => {
      const result = await repository.createQueryBuilder().insert().values(row)
        .onConflict('("recipient_user_id", "event_key") DO NOTHING').returning("id").execute();
      return result.raw.length > 0;
    });
  }

  async getAlertsForRecipient(recipientUserId, { status, limit = 50, cursor } = {}) {
    text(recipientUserId, "recipient");
    if (status !== undefined && !STATUSES.includes(status)) throw new TypeError("Invalid alert status.");
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new TypeError("Invalid pagination.");
    if (cursor !== undefined) {
      if (!Number.isSafeInteger(cursor?.created_at) || cursor.created_at < 0) throw new TypeError("Invalid cursor.");
      text(cursor.id, "cursor ID");
    }
    const scope = { recipient_user_id: recipientUserId, status: status ?? Not("DISMISSED") };
    return this.execute(repository => repository.find({
      where: cursor ? [
        { ...scope, created_at: LessThan(cursor.created_at) },
        { ...scope, created_at: cursor.created_at, id: LessThan(cursor.id) },
      ] : scope,
      order: { created_at: "DESC", id: "DESC" }, take: limit,
    }));
  }

  // Claim email separately from the visible alert. Missing email/lookups leave it
  // pending so another evaluation can retry; ambiguous sends retain the claim.
  async claimEmailForAlert(recipientUserId, eventKey) {
    text(recipientUserId, "recipient"); text(eventKey, "event key");
    return this.execute(async repository => {
      const result = await repository.createQueryBuilder().update()
        .set({ email_pending: false })
        .where("recipient_user_id = :recipientUserId AND event_key = :eventKey", { recipientUserId, eventKey })
        .andWhere("email_pending = :pending", { pending: true }).execute();
      return result.affected > 0;
    });
  }

  async changeStatus(recipientUserId, alertId, status, from, returnAlert = false) {
    text(recipientUserId, "recipient"); text(alertId, "alert ID");
    const now = this.now();
    return this.execute(async (repository) => {
      const query = repository.createQueryBuilder().update()
        .set({ status, updated_at: () => 'GREATEST("updated_at" + 1, :now)' }).setParameter("now", now)
        .where("id = :alertId AND recipient_user_id = :recipientUserId", { alertId, recipientUserId })
        .andWhere("status IN (:...from)", { from });
      if (returnAlert) query.returning(["id", "alert_type", "property_id", "review_id", "status", "created_at", "updated_at"]);
      const result = await query.execute();
      if (!returnAlert) return result.affected > 0;
      const row = result.raw[0];
      return row ? { ...row, created_at: Number(row.created_at), updated_at: Number(row.updated_at) } : null;
    });
  }

  updateStatusForRecipient(recipientUserId, alertId, action) {
    if (action === "read") return this.changeStatus(recipientUserId, alertId, "READ", ["UNREAD"], true);
    if (action === "dismiss") return this.changeStatus(recipientUserId, alertId, "DISMISSED", ["UNREAD", "READ"], true);
    throw new TypeError("Invalid alert action.");
  }

  countUnreadForRecipient(recipientUserId) {
    text(recipientUserId, "recipient");
    return this.execute(repository => repository.count({ where: { recipient_user_id: recipientUserId, status: "UNREAD" } }));
  }

  findAlertForRecipient(recipientUserId, alertId) {
    text(recipientUserId, "recipient"); text(alertId, "alert ID");
    return this.execute(repository => repository.findOne({ where: { id: alertId, recipient_user_id: recipientUserId } }));
  }

  markAlertAsRead(recipientUserId, alertId) {
    return this.changeStatus(recipientUserId, alertId, "READ", ["UNREAD"]);
  }

  dismissAlert(recipientUserId, alertId) {
    return this.changeStatus(recipientUserId, alertId, "DISMISSED", ["UNREAD", "READ"]);
  }
}
