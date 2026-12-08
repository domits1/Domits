import { randomUUID } from "node:crypto";

import { ChannelIntegrationChannel } from "database/models/unified/integrations/ChannelIntegrationChannel";

import Database from "../../integrations/ORM/index.js";
import { isLostInsertRace } from "../utils/lostInsertRace.js";

const DISCONNECTING = "DISCONNECTING";

export default class ChannelIntegrationChannelRepository {
  async findByChannelAndListing(channexChannelId, domitsPropertyId) {
    const client = await Database.getInstance();
    const row = await client
      .getRepository(ChannelIntegrationChannel)
      .createQueryBuilder("c")
      .where("c.channexChannelId = :id", { id: channexChannelId })
      .andWhere("c.domitsPropertyId = :d", { d: domitsPropertyId })
      .getOne();
    return row ?? null;
  }

  async listByDomitsPropertyId(domitsPropertyId) {
    const client = await Database.getInstance();
    return client
      .getRepository(ChannelIntegrationChannel)
      .createQueryBuilder("c")
      .where("c.domitsPropertyId = :d", { d: domitsPropertyId })
      .getMany();
  }

  // An Airbnb channel carries several listings, so only this listing's row is reused. A row that is still
  // DISCONNECTING is left alone: it already sent availability 0, and starting again would lose that. The insert
  // that follows is then refused by the unique index, and the route reads the row again.
  async startDisconnect({ channexChannelId, otaCode, integrationPropertyId, domitsPropertyId, hostId, now }) {
    const client = await Database.getInstance();
    const state = {
      integrationPropertyId,
      hostId,
      otaCode,
      status: DISCONNECTING,
      lastErrorCode: null,
      disconnectRequestedAt: null,
      attemptCount: 0,
      updatedAt: now,
    };

    const updated = await client
      .createQueryBuilder()
      .update(ChannelIntegrationChannel)
      .set(state)
      .where('"channexChannelId" = :id', { id: channexChannelId })
      .andWhere('"domitsPropertyId" = :d', { d: domitsPropertyId })
      .andWhere("status <> :status", { status: DISCONNECTING })
      .execute();
    if (updated?.affected > 0) return;

    await client
      .createQueryBuilder()
      .insert()
      .into(ChannelIntegrationChannel)
      .values({ id: randomUUID(), ...state, channexChannelId, domitsPropertyId, createdAt: now })
      .execute();
  }

  // The row remembers that this channel was connected for the listing, so Domits can tell later that it was
  // switched off in Channex itself. Returns false when another request already saved it.
  async rememberConnected(connected) {
    const client = await Database.getInstance();
    try {
      await this.#insertActive(client, connected);
      return true;
    } catch (error) {
      if (isLostInsertRace(error)) return false;
      throw error;
    }
  }

  #insertActive(
    client,
    { channexChannelId, otaCode, integrationPropertyId, domitsPropertyId, hostId, lastErrorCode = null, now }
  ) {
    return client
      .createQueryBuilder()
      .insert()
      .into(ChannelIntegrationChannel)
      .values({
        id: randomUUID(),
        integrationPropertyId,
        domitsPropertyId,
        hostId,
        channexChannelId,
        otaCode,
        status: "ACTIVE",
        lastErrorCode,
        disconnectRequestedAt: null,
        attemptCount: 0,
        createdAt: now,
        updatedAt: now,
      })
      .execute();
  }

  // lastErrorCode is set when the booking import on reconnect was refused, so the team can re-run it.
  async markReconnected(id, now, lastErrorCode = null) {
    const client = await Database.getInstance();
    const updated = await client
      .createQueryBuilder()
      .update(ChannelIntegrationChannel)
      .set({ status: "ACTIVE", lastErrorCode, disconnectRequestedAt: null, attemptCount: 0, updatedAt: now })
      .where("id = :id", { id })
      .andWhere("status = :status", { status: "DISCONNECTED" })
      .execute();
    return updated?.affected > 0;
  }

  // The host switched off a channel that was already off in Channex itself. A running switch-off is left to the worker.
  async acknowledgeDisconnected(id, now) {
    const client = await Database.getInstance();
    const updated = await client
      .createQueryBuilder()
      .update(ChannelIntegrationChannel)
      .set({ status: "DISCONNECTED", lastErrorCode: null, updatedAt: now })
      .where("id = :id", { id })
      .andWhere("status IN (:...statuses)", { statuses: ["ACTIVE", "ERROR"] })
      .execute();
    return updated?.affected > 0;
  }

  // Oldest first, so a stuck row cannot starve the others.
  async listDisconnecting(limit) {
    const client = await Database.getInstance();
    return client
      .getRepository(ChannelIntegrationChannel)
      .createQueryBuilder("c")
      .where("c.status = :status", { status: DISCONNECTING })
      .orderBy("c.updatedAt", "ASC")
      .take(limit)
      .getMany();
  }

  // The wait before taking the listing off counts from here, and that step gets its own attempts.
  markClosed(id, now) {
    return this.#updateWhileDisconnecting(id, {
      disconnectRequestedAt: now,
      attemptCount: 0,
      lastErrorCode: null,
      updatedAt: now,
    });
  }

  recordRetry(id, errorCode, now) {
    return this.#updateWhileDisconnecting(id, {
      attemptCount: () => '"attemptCount" + 1',
      lastErrorCode: errorCode,
      updatedAt: now,
    });
  }

  markDisconnected(id, now) {
    return this.#updateWhileDisconnecting(id, { status: "DISCONNECTED", lastErrorCode: null, updatedAt: now });
  }

  markError(id, errorCode, now) {
    return this.#updateWhileDisconnecting(id, { status: "ERROR", lastErrorCode: errorCode, updatedAt: now });
  }

  async #updateWhileDisconnecting(id, change) {
    const client = await Database.getInstance();
    const updated = await client
      .createQueryBuilder()
      .update(ChannelIntegrationChannel)
      .set(change)
      .where("id = :id", { id })
      .andWhere("status = :status", { status: DISCONNECTING })
      .execute();
    return updated?.affected > 0;
  }
}
