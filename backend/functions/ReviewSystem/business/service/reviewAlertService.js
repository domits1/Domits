import { GUEST_ALERT_TYPES } from "../model/reviewAlertRules.js";
import { ReviewAlertRepository } from "../../data/reviewAlertRepository.js";
import { BadRequestException } from "../../util/exception/badRequestException.js";
import { NotFoundException } from "../../util/exception/notFoundException.js";
import { assertCaller } from "../model/reviewRules.js";

const FIELDS = ["id", "alert_type", "property_id", "review_id", "status", "created_at", "updated_at"];
const display = alert => ({ ...Object.fromEntries(FIELDS.map(key => [key, alert[key] ?? null])),
  display: { destination: Object.values(GUEST_ALERT_TYPES).includes(alert.alert_type)
    ? "/guestdashboard/reviews" : "/hostdashboard/reviews" } });
const invalid = message => { throw new BadRequestException(message); };
function pageNumber(value, fallback, minimum, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d+$/.test(value)) invalid("Invalid pagination parameter.");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < minimum || parsed > maximum) invalid("Invalid pagination parameter.");
  return parsed;
}

export class ReviewAlertService {
  constructor({ repository = new ReviewAlertRepository() } = {}) { this.repository = repository; }

  async list(recipient, query = {}) {
    assertCaller(recipient);
    if (Object.keys(query).some(key => !["status", "limit", "cursor"].includes(key))) invalid("Unsupported alert query parameter.");
    const { status } = query;
    if (status !== undefined && !["UNREAD", "READ", "DISMISSED"].includes(status)) invalid("Invalid alert status.");
    const limit = pageNumber(query.limit, 50, 1, 100);
    let cursor;
    if (query.cursor !== undefined) {
      try {
        if (typeof query.cursor !== "string" || query.cursor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(query.cursor)) throw new Error();
        const decoded = Buffer.from(query.cursor, "base64url");
        if (decoded.toString("base64url") !== query.cursor) throw new Error();
        const values = JSON.parse(decoded.toString("utf8"));
        if (!Array.isArray(values) || values.length !== 3 || values[2] !== (status ?? null)
          || !Number.isSafeInteger(values[0]) || values[0] < 0
          || typeof values[1] !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(values[1])) throw new Error();
        cursor = { created_at: values[0], id: values[1] };
      } catch { invalid("Invalid alert cursor."); }
    }
    const [alerts, unreadCount] = await Promise.all([
      this.repository.getAlertsForRecipient(recipient, { status, limit, cursor }),
      this.repository.countUnreadForRecipient(recipient),
    ]);
    const last = alerts.at(-1);
    const next_cursor = alerts.length === limit && last
      ? Buffer.from(JSON.stringify([last.created_at, last.id, status ?? null])).toString("base64url") : null;
    return { alerts: alerts.map(display), unread_count: unreadCount, limit, next_cursor };
  }

  async update(recipient, id, action) {
    assertCaller(recipient);
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,255}$/.test(id)) invalid("Invalid alert ID.");
    if (!["read", "dismiss"].includes(action)) invalid("Invalid alert action.");
    const changed = await this.repository.updateStatusForRecipient(recipient, id, action);
    if (changed) return { alert: display(changed) };
    // An unchanged row is an idempotent success; dismissed alerts are never reopened.
    const alert = await this.repository.findAlertForRecipient(recipient, id);
    if (!alert) throw new NotFoundException("Review alert not found.");
    return { alert: display(alert) };
  }
}
