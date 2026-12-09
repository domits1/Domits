import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import getHostEmailById from "./getHostEmailById.js";
import FinanceNotificationRepository from "../data/financeNotificationRepository.js";
import { getFinanceNotificationRule, normalizeFinanceNotificationEventType } from "../.shared/financeNotificationMatrix.js";

const financeNotificationClient = new LambdaClient({ region: process.env.AWS_REGION || "eu-north-1" });

const isValidFinanceEmail = (email) => {
  const parts = email.split("@");
  if (parts.length !== 2 || !parts[0] || !parts[1] || /\s/.test(email)) return false;
  const domainParts = parts[1].split(".");
  return domainParts.length > 1 && domainParts.every(Boolean);
};

const normalizeFinanceEmails = (emails) => [
  ...new Set(
    emails
      .map((email) => String(email || "").trim().toLowerCase())
      .filter(isValidFinanceEmail)
  ),
];

const resolveFinanceNotificationPriority = (contextPriority, rulePriority) => {
  if (contextPriority === "P0" || contextPriority === "P1") return contextPriority;
  if (rulePriority === "P0/P1") return "P1";
  return rulePriority;
};

export const OWNER_PREFERENCE_EVENT_KEYS = Object.freeze({
  GUEST_PAYMENT_RECEIVED: "owner_revenue_received",
  REFUND_INITIATED: "finance_refund_initiated",
  REFUND_COMPLETED: "finance_refund_completed",
  OWNER_PAYOUT_GENERATED: "owner_payout_generated",
  OWNER_PAYOUT_FAILED: "owner_payout_failed",
  COMMISSION_CALCULATED: "finance_commission_calculated",
  CHARGEBACK: "finance_chargeback",
  TAX_REPORTING_EVENT: "finance_tax_reporting_event",
});

class FinanceNotificationService {
  constructor({
    financeNotificationRepository = new FinanceNotificationRepository(),
    getHostEmailByIdFn = getHostEmailById,
    lambdaClient = financeNotificationClient,
  } = {}) {
    this.financeNotificationRepository = financeNotificationRepository;
    this.getHostEmailById = getHostEmailByIdFn;
    this.lambdaClient = lambdaClient;
  }

  isOwnerEmailEnabled(owner, eventType, preferencesByUserId, preferenceLookupFailed) {
    const normalizedEventType = normalizeFinanceNotificationEventType(eventType);
    const eventKey = OWNER_PREFERENCE_EVENT_KEYS[normalizedEventType];
    if (!eventKey) {
      console.warn("Finance notification owner event has no preference mapping", { eventType: normalizedEventType });
      return false;
    }
    if (!owner.owner_user_id) return true;
    if (preferenceLookupFailed) return false;

    const record = preferencesByUserId.get(owner.owner_user_id);
    if (!record) return true;

    try {
      const preferences = JSON.parse(record.preferences || "{}");
      const choice = preferences?.[eventKey];
      if (typeof choice === "boolean") return choice;
      return typeof choice?.email === "boolean" ? choice.email : true;
    } catch (error) {
      console.error("Finance notification owner preference document is invalid", {
        ownerId: owner.id,
        code: error?.code || error?.name || "INVALID_PREFERENCES",
      });
      return false;
    }
  }

  async getHostEmails(hostId) {
    if (!hostId) return [];

    try {
      const email = await this.getHostEmailById(hostId);
      return email ? [email] : [];
    } catch (error) {
      console.error("Finance notification host lookup failed", {
        hostId,
        code: error?.code || error?.name || "HOST_LOOKUP_FAILED",
      });
      return [];
    }
  }

  async getOwnerEmails(hostId, propertyId, eventType) {
    if (!hostId || !propertyId) return [];

    try {
      const owners = await this.financeNotificationRepository.getActivePropertyOwners(hostId, propertyId);
      const userIds = [...new Set(owners.map(({ owner_user_id }) => owner_user_id).filter(Boolean))];
      let preferencesByUserId = new Map();
      let preferenceLookupFailed = false;

      if (userIds.length > 0) {
        try {
          const records = await this.financeNotificationRepository.getHostNotificationPreferencesForUsers(userIds);
          preferencesByUserId = new Map(records.map((record) => [record.user_id, record]));
        } catch (error) {
          preferenceLookupFailed = true;
          console.error("Finance notification owner preference lookup failed", {
            hostId,
            propertyId,
            code: error?.code || error?.name || "PREFERENCE_LOOKUP_FAILED",
          });
        }
      }

      return owners
        .filter((owner) => this.isOwnerEmailEnabled(owner, eventType, preferencesByUserId, preferenceLookupFailed))
        .map(({ email }) => email);
    } catch (error) {
      console.error("Finance notification property owner lookup failed", {
        hostId,
        propertyId,
        code: error?.code || error?.name || "OWNER_LOOKUP_FAILED",
      });
      return [];
    }
  }

  isTeamMemberForRoles(member, roles) {
    const role = String(member?.role || "").trim();
    const isFinanceMember = roles.includes("FINANCE") && role === "Financial Manager";
    const isManager = roles.includes("MANAGER") && role.endsWith("Manager") && role !== "Financial Manager";
    return isFinanceMember || isManager;
  }

  async getTeamEmails(hostId, roles) {
    try {
      const members = await this.financeNotificationRepository.getActiveTeamMembers(hostId);
      return members.filter((member) => this.isTeamMemberForRoles(member, roles)).map((member) => member.member_email);
    } catch (error) {
      console.error("Finance notification team lookup failed", { code: error?.code || error?.name || "LOOKUP_FAILED" });
      return [];
    }
  }

  async resolveRecipients(hostId, roles, { eventType, propertyId } = {}) {
    const recipients = [];

    if (roles.includes("OWNER")) {
      const [hostEmails, ownerEmails] = await Promise.all([
        this.getHostEmails(hostId),
        this.getOwnerEmails(hostId, propertyId, eventType),
      ]);
      recipients.push(...hostEmails, ...ownerEmails);
    }

    if (hostId && (roles.includes("FINANCE") || roles.includes("MANAGER"))) {
      recipients.push(...await this.getTeamEmails(hostId, roles));
    }

    if (roles.includes("DOMITS_ADMIN")) {
      recipients.push(...String(process.env.DOMITS_FINANCE_ADMIN_EMAILS || "").split(","));
    }

    return normalizeFinanceEmails(recipients);
  }

  async send(eventType, context = {}) {
    const rule = getFinanceNotificationRule(eventType);
    if (!rule) return;

    try {
      const recipients = await this.resolveRecipients(context.hostId, rule.recipients, {
        eventType,
        propertyId: context.propertyId,
      });
      if (!recipients.length) return;
      const priority = resolveFinanceNotificationPriority(context.priority, rule.priority);
      const references = [
        ["Booking", context.bookingId],
        ["Property", context.propertyId],
        ["Payment", context.paymentId],
        ["Refund", context.refundId],
        ["Payout", context.payoutId],
        ["Transaction", context.transactionId],
      ].filter(([, value]) => value !== undefined && value !== null && String(value).trim());
      const body = [
        `Event: ${rule.label}`,
        `Priority: ${priority}`,
        ...references.map(([label, value]) => `${label}: ${value}`),
        "",
        "Review the relevant records in your Domits dashboard.",
      ].join("\n");
      const results = await Promise.allSettled(recipients.map(async (toEmail) =>
        this.lambdaClient.send(new InvokeCommand({
          FunctionName: process.env.EMAIL_NOTIFICATION_LAMBDA_NAME || "EmailNotificationService",
          InvocationType: "Event",
          Payload: Buffer.from(JSON.stringify({
            body: {
              toEmail,
              subject: `Domits Finance: ${rule.label} (${priority})`,
              body,
            },
          })),
        }))
      ));
      const failed = results.filter((result) => result.status === "rejected").length;
      if (failed) console.error("Finance notification delivery failed", { eventType, failed });
    } catch (error) {
      console.error("Finance notification dispatch failed", { eventType, code: error?.code || error?.name || "DELIVERY_FAILED" });
    }
  }
}

const financeNotificationService = new FinanceNotificationService();

export const sendFinanceNotification = (eventType, context = {}) =>
  financeNotificationService.send(eventType, context);

export default FinanceNotificationService;
