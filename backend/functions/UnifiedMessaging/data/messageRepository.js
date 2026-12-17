import Database from "../.shared/integrations/ORM/index.js";
import { UnifiedMessage } from "database/models/unified/messaging/UnifiedMessage";
import { UnifiedThread } from "database/models/unified/messaging/UnifiedThread";
import { randomUUID } from "node:crypto";
import { serializeAttachments } from "../util/storedAttachments.js";

export const PLATFORM_MESSAGE_UNIQUE_INDEX = "idx_unified_message_platform_message_unique";

export const isPlatformMessageUniqueError = (error) => {
  const code = error?.code || error?.driverError?.code;
  if (code !== "23505") return false;

  const constraint = String(error?.constraint || error?.driverError?.constraint || "");
  if (constraint) return constraint === PLATFORM_MESSAGE_UNIQUE_INDEX;

  const detail = String(error?.detail || error?.driverError?.detail || error?.message || "");
  return detail.includes(PLATFORM_MESSAGE_UNIQUE_INDEX);
};

const EMAILED_KEY = "emailedToGuestAt";

const mergeMetadata = (stored, patch) => {
  let parsed = {};
  if (typeof stored === "string") {
    try {
      parsed = JSON.parse(stored) || {};
    } catch {
      parsed = { rawMetadata: stored };
    }
  } else if (stored && typeof stored === "object") {
    parsed = stored;
  }
  return JSON.stringify({ ...parsed, ...patch });
};

class MessageRepository {
  async createMessage(data) {
    const client = await Database.getInstance();
    const id = randomUUID();
    const createdAt = data.createdAt ?? Date.now();

    await client
      .createQueryBuilder()
      .insert()
      .into(UnifiedMessage)
      .values({
        id,
        threadId: data.threadId,
        senderId: data.senderId,
        recipientId: data.recipientId,
        content: data.content,
        platformMessageId: data.platformMessageId ?? null,
        automationDeliveryId: data.automationDeliveryId ?? null,
        createdAt,
        isRead: data.isRead ?? false,
        metadata: data.metadata ?? null,
        attachments: serializeAttachments(data.attachments),
        deliveryStatus: data.deliveryStatus || "pending",
        direction: data.direction ?? null,
        externalCreatedAt: data.externalCreatedAt ?? null,
        externalSenderType: data.externalSenderType ?? null,
        complianceStatus: data.complianceStatus ?? null,
        errorCode: data.errorCode ?? null,
        errorMessage: data.errorMessage ?? null,
      })
      .execute();

    return {
      id,
      ...data,
      createdAt,
    };
  }

  async platformMessageExists(threadId, platformMessageId) {
    if (!platformMessageId) return false;
    const client = await Database.getInstance();

    const count = await client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("m")
      .where("m.threadId = :threadId", { threadId })
      .andWhere("m.platformMessageId = :platformMessageId", { platformMessageId })
      .getCount();

    return count > 0;
  }

  async createMessageIfNotExists(data) {
    if (data.platformMessageId) {
      const exists = await this.platformMessageExists(data.threadId, data.platformMessageId);
      if (exists) return false;
    }

    try {
      return await this.createMessage(data);
    } catch (error) {
      if (isPlatformMessageUniqueError(error)) return false;
      throw error;
    }
  }

  async findByPlatformMessageId(platformMessageId) {
    if (!platformMessageId) return null;

    const client = await Database.getInstance();
    return client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("m")
      .where("m.platformMessageId = :platformMessageId", { platformMessageId })
      .orderBy("m.createdAt", "DESC")
      .getOne();
  }

  async findByAutomationDeliveryId(automationDeliveryId) {
    if (!automationDeliveryId) return null;
    const client = await Database.getInstance();
    return client.getRepository(UnifiedMessage).findOne({ where: { automationDeliveryId } });
  }

  async createAutomatedMessageIfEligible(data) {
    const client = await Database.getInstance();
    const id = randomUUID();
    const schema = client?.options?.schema || "main";
    const safeSchema = /^[a-z_][a-z0-9_]*$/i.test(schema) ? schema : "main";
    const rows = await client.query(
      `INSERT INTO ${safeSchema}.unified_message (
         "id", "threadId", "senderId", "recipientId", "content", automationdeliveryid,
         "createdAt", "isRead", "metadata", "attachments", "deliveryStatus", direction
       )
       SELECT $1, $2, $3, $4, $5, $6, $7, FALSE, $8, NULL, $9, $10
         FROM ${safeSchema}.message_automation_delivery delivery
         JOIN ${safeSchema}.message_automation automation ON automation.id = delivery.automationid
         JOIN ${safeSchema}.booking booking ON booking.id = delivery.bookingid
         JOIN ${safeSchema}.property property ON property.id = booking.property_id
        WHERE delivery.id = $6
          AND delivery.status = 'PROCESSING'
          AND automation.id = $11
          AND automation.hostid = $3
          AND automation.status = 'ACTIVE'
          AND (automation.propertyid IS NULL OR automation.propertyid = $12)
          AND booking.id = $13
          AND booking.hostid = $3
          AND booking.guestid = $4
          AND booking.property_id = $12
          AND LOWER(TRIM(booking.status)) = 'paid'
          AND property.hostid = $3
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [
        id,
        data.threadId,
        data.senderId,
        data.recipientId,
        data.content,
        data.automationDeliveryId,
        data.createdAt,
        data.metadata ?? null,
        data.deliveryStatus ?? "delivered",
        data.direction ?? "OUTBOUND",
        data.automationId,
        data.propertyId,
        data.bookingId,
      ]
    );
    const message = await this.findByAutomationDeliveryId(data.automationDeliveryId);
    return { message, created: Array.isArray(rows) && rows.length === 1 };
  }

  async updateMessageStatusByPlatformMessageId(platformMessageId, patch = {}) {
    if (!platformMessageId) return null;

    const client = await Database.getInstance();
    const existing = await this.findByPlatformMessageId(platformMessageId);
    if (!existing) return null;

    const nextMetadata = patch.metadataPatch
      ? mergeMetadata(existing.metadata, patch.metadataPatch)
      : (existing.metadata ?? null);

    const next = {
      ...existing,
      deliveryStatus: patch.deliveryStatus ?? existing.deliveryStatus,
      errorCode: patch.errorCode ?? existing.errorCode,
      errorMessage: patch.errorMessage ?? existing.errorMessage,
      metadata: nextMetadata,
    };

    await client
      .createQueryBuilder()
      .update(UnifiedMessage)
      .set({
        deliveryStatus: next.deliveryStatus,
        errorCode: next.errorCode,
        errorMessage: next.errorMessage,
        metadata: next.metadata,
      })
      .where("id = :id", { id: existing.id })
      .execute();

    return next;
  }

  async getMessagesByThreadId(threadId) {
    const client = await Database.getInstance();
    const messages = await client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("message")
      .where("message.threadId = :threadId", { threadId })
      .orderBy("message.createdAt", "ASC")
      .getMany();

    return messages;
  }

  async markThreadMessagesRead(threadId, recipientId) {
    const client = await Database.getInstance();
    const result = await client
      .createQueryBuilder()
      .update(UnifiedMessage)
      .set({ isRead: true })
      .where({ threadId, recipientId, isRead: false })
      .execute();
    return result?.affected ?? 0;
  }

  async getUnreadCountsForThreads(threadIds, recipientId) {
    if (!Array.isArray(threadIds) || threadIds.length === 0) return {};
    const client = await Database.getInstance();
    const rows = await client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("message")
      .select("message.threadId", "threadId")
      .addSelect("COUNT(*)", "count")
      .where("message.threadId IN (:...threadIds)", { threadIds })
      .andWhere("message.recipientId = :recipientId", { recipientId })
      .andWhere("message.isRead = :isRead", { isRead: false })
      .groupBy("message.threadId")
      .getRawMany();

    return rows.reduce((acc, row) => {
      acc[row.threadId] = Number(row.count);
      return acc;
    }, {});
  }

  async getLatestIncomingMessage(threadId, recipientId) {
    const client = await Database.getInstance();
    return client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("message")
      .where("message.threadId = :threadId", { threadId })
      .andWhere("message.recipientId = :recipientId", { recipientId })
      .orderBy("message.createdAt", "DESC")
      .addOrderBy("message.id", "DESC")
      .getOne();
  }

  async hasOlderUnreadMessage({ messageId, threadId, recipientId, createdAt, since }) {
    const client = await Database.getInstance();
    const older = await client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("message")
      .select("message.id")
      .where("message.threadId = :threadId", { threadId })
      .andWhere("message.recipientId = :recipientId", { recipientId })
      .andWhere("message.isRead = :isRead", { isRead: false })
      .andWhere("message.createdAt >= :since", { since })
      .andWhere("(message.createdAt < :createdAt OR (message.createdAt = :createdAt AND message.id < :messageId))", {
        createdAt,
        messageId,
      })
      .limit(1)
      .getOne();
    return Boolean(older);
  }

  async hasUnreadEmailedMessage({ threadId, recipientId, since }) {
    const client = await Database.getInstance();
    const emailed = await client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("message")
      .select("message.id")
      .where("message.threadId = :threadId", { threadId })
      .andWhere("message.recipientId = :recipientId", { recipientId })
      .andWhere("message.isRead = :isRead", { isRead: false })
      .andWhere("message.createdAt >= :since", { since })
      .andWhere("message.metadata LIKE :emailed", { emailed: `%"${EMAILED_KEY}":%` })
      .limit(1)
      .getOne();
    return Boolean(emailed);
  }

  async markEmailed(messageId) {
    const message = await this.getMessageById(messageId);
    if (!message) return;

    const client = await Database.getInstance();
    await client
      .createQueryBuilder()
      .update(UnifiedMessage)
      .set({ metadata: mergeMetadata(message.metadata, { [EMAILED_KEY]: Date.now() }) })
      .where("id = :id", { id: messageId })
      .execute();
  }

  async findUnreadGuestConversations({ since, until }) {
    const client = await Database.getInstance();
    const rows = await client
      .getRepository(UnifiedMessage)
      .createQueryBuilder("message")
      .innerJoin(UnifiedThread, "thread", "thread.id = message.threadId")
      .select("thread.hostId", "hostId")
      .addSelect("thread.id", "threadId")
      .addSelect("thread.platform", "platform")
      .addSelect("thread.bookingId", "bookingId")
      .addSelect("COUNT(message.id)", "unread")
      .where("message.recipientId = thread.hostId")
      .andWhere("message.isRead = :isRead", { isRead: false })
      .andWhere("message.createdAt >= :since AND message.createdAt < :until", { since, until })
      .groupBy("thread.id")
      .addGroupBy("thread.hostId")
      .addGroupBy("thread.platform")
      .addGroupBy("thread.bookingId")
      .getRawMany();
    return rows.map((row) => ({ ...row, unread: Number(row.unread) }));
  }

  async getMessageById(messageId) {
    if (!messageId) return null;
    const client = await Database.getInstance();
    return client.getRepository(UnifiedMessage).findOne({ where: { id: messageId } });
  }

  async claimFailedMessageForRetry(messageId) {
    const client = await Database.getInstance();
    const result = await client
      .createQueryBuilder()
      .update(UnifiedMessage)
      .set({ deliveryStatus: "pending" })
      .where({ id: messageId, deliveryStatus: "failed" })
      .execute();
    return result?.affected ?? 0;
  }

  async updateDeliveryResult(messageId, patch) {
    const client = await Database.getInstance();
    await client.createQueryBuilder().update(UnifiedMessage).set(patch).where({ id: messageId }).execute();
    return this.getMessageById(messageId);
  }

  async markMessageUnread(messageId) {
    const client = await Database.getInstance();
    const result = await client
      .createQueryBuilder()
      .update(UnifiedMessage)
      .set({ isRead: false })
      .where({ id: messageId, isRead: true })
      .execute();
    return result?.affected ?? 0;
  }
}

export default MessageRepository;
