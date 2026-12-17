import { createHash } from "node:crypto";
import { ReviewAlertRepository } from "../../data/reviewAlertRepository.js";
import { ReviewAlertRecipientRepository } from "../../data/reviewAlertRecipientRepository.js";
import { ReviewNotificationRepository } from "../../data/reviewNotificationRepository.js";
import { ALERT_TYPES, ADMIN_ALERT_TYPES, GUEST_ALERT_TYPES } from "../model/reviewAlertRules.js";
import { ReviewAlertPreferencesRepository } from "../../data/reviewAlertPreferencesRepository.js";

const SUPPORTED_TYPES = { ...ALERT_TYPES, ...ADMIN_ALERT_TYPES, ...GUEST_ALERT_TYPES };
const PREFERENCE_KEYS = {
  NEW_REVIEW: "manager_review_received", LOW_RATING: "manager_low_review",
};
const validId = value => typeof value === "string" && value.length <= 255 && /^[^\s\x00-\x1f\x7f]+$/.test(value);
const rating = value => typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 5;

function assertValidEvent(event) {
  if (!Object.values(SUPPORTED_TYPES).includes(event.type) || !validId(event.propertyId)
    || (event.reviewId !== undefined && !validId(event.reviewId))
    || (event.type !== ALERT_TYPES.DECLINING_RATING && !event.reviewId)
    || typeof event.eventKey !== "string" || !event.eventKey.trim()
    || !Number.isSafeInteger(event.eventTimestamp) || event.eventTimestamp < 0
    || event.eventTimestamp > 8640000000000000) throw new TypeError("Invalid review alert.");
}

function alertEmail(content) {
  const messages = {
    NEW_REVIEW: ["New guest review for your property", "Your property has received a new guest review."],
    LOW_RATING: ["Low guest rating for your property", "Your property has received a low-rated guest review."],
    DECLINING_RATING: ["Your property's review rating is declining", "Your property's average guest review rating has declined."],
    RESPONSE_OVERDUE: ["A guest review is waiting for your response", "A guest review has passed the response deadline and is still waiting for a host response."],
  };
  const [subject, summary] = messages[content.alertType] ?? [
    "Domits review notification", "You have a new review notification.",
  ];
  const scores = content.alertType === ALERT_TYPES.DECLINING_RATING
    ? [["Previous average rating", content.previousRating], ["Current average rating", content.currentRating]]
    : [["Guest rating", content.overallRating]];
  const details = scores.filter(([, value]) => rating(value))
    .map(([label, value]) => `${label}: ${content.alertType === ALERT_TYPES.DECLINING_RATING ? value.toFixed(1) : value}/5`).join("\n");
  const timestamp = messages[content.alertType] ? "" : content.eventTimestamp;
  return { subject, body: [summary, details, timestamp, `View your reviews:\n${content.destination}`]
    .filter(Boolean).join("\n\n") };
}

// Internal delivery boundary for ReviewAlertRules candidates; no publication hooks.
export class ReviewAlertNotificationService {
  constructor({ repository = new ReviewAlertRepository(), recipients = new ReviewAlertRecipientRepository(),
    preferences = new ReviewAlertPreferencesRepository(), notifier = new ReviewNotificationRepository(),
    logger = console } = {}) {
    Object.assign(this, { repository, recipients, preferences, notifier, logger });
  }

  async deliver(event = {}, { isEligible = async () => true } = {}) {
    try {
      assertValidEvent(event);
      // Hash the rule's deterministic identity to fit the model's bounded key.
      const eventKey = createHash("sha256").update(JSON.stringify([
        event.type, event.propertyId, event.reviewId ?? null, event.eventKey,
      ])).digest("hex");
      const content = {
        alertType: event.type, propertyId: event.propertyId,
        ...(event.reviewId ? { reviewId: event.reviewId } : {}),
        ...Object.fromEntries(["overallRating", "previousRating", "currentRating"]
          .filter(key => rating(event[key])).map(key => [key, event[key]])),
        destination: Object.values(GUEST_ALERT_TYPES).includes(event.type) ? "https://domits.com/guestdashboard/reviews"
          : Object.values(ADMIN_ALERT_TYPES).includes(event.type)
          ? "https://domits.com/hostdashboard/admin/review-approval" : "https://domits.com/hostdashboard/reviews",
        eventTimestamp: new Date(event.eventTimestamp).toISOString(),
      };
      const results = [];
      const resolved = await this.recipients.resolve(event);
      const unique = new Map(resolved.map(recipient => [recipient.userId, recipient]));
      for (const recipient of unique.values()) {
        results.push(await this.deliverToRecipient(event, eventKey, content, recipient, isEligible));
      }
      return results;
    } catch (error) {
      this.logFailure(Object.values(SUPPORTED_TYPES).includes(event?.type) ? event.type : "INVALID", error);
      return [{ status: "FAILED" }];
    }
  }

  async deliverToRecipient(event, eventKey, content, { userId: recipient, role }, isEligible) {
    try {
      if (!(await isEligible())) return { recipient, status: "INELIGIBLE" };
      const setting = await this.recipientPreference(event.type, recipient, role);
      const emailDisabled = setting === false || setting?.email === false;
      await this.repository.createAlertIfMissing({ recipient_user_id: recipient,
        property_id: event.propertyId, review_id: event.reviewId ?? null,
        alert_type: event.type, event_key: eventKey,
        status: setting === false || setting?.inApp === false ? "DISMISSED" : "UNREAD",
        email_pending: !emailDisabled });
      if (emailDisabled) {
        // Cancel older pending lookups so opting back in cannot send an old event.
        await this.repository.claimEmailForAlert(recipient, eventKey);
        return { recipient, status: "EMAIL_DISABLED" };
      }
      const status = await this.deliverEmail(recipient, eventKey, content);
      return { recipient, status };
    } catch (error) {
      this.logFailure(event.type, error);
      return { recipient, status: "FAILED" };
    }
  }

  async recipientPreference(type, recipient, role) {
    const record = await this.preferences.findByUserId(recipient);
    const settings = JSON.parse(record?.preferences || "{}");
    const key = role === "owner"
      ? (["LOW_RATING", "DECLINING_RATING"].includes(type) ? "owner_negative_review" : undefined)
      : PREFERENCE_KEYS[type];
    return key ? settings[key] : undefined;
  }

  async deliverEmail(recipient, eventKey, content) {
    const body = await this.notifier.invoke("GetUserInfo", { UserId: recipient });
    const users = typeof body === "string" ? JSON.parse(body) : body;
    const email = users?.[0]?.Attributes?.find(attribute => attribute.Name === "email")?.Value;
    if (!email) return "EMAIL_UNAVAILABLE";
    if (!(await this.repository.claimEmailForAlert(recipient, eventKey))) return "DUPLICATE";
    // Keep the claim after an ambiguous send failure to prevent duplicate email.
    await this.notifier.invoke("EmailNotificationService", { body: { toEmail: email, ...alertEmail(content) } });
    return "SENT";
  }

  logFailure(alertType, error) {
    this.logger.error("Review alert notification failed", { alertType,
      code: error?.dependency ? "NOTIFICATION_DEPENDENCY_FAILED" : "DELIVERY_FAILED" });
  }
}
