import { randomUUID } from "node:crypto";

import { ChannelIntegrationChannel } from "database/models/unified/integrations/ChannelIntegrationChannel";

import Database from "../../integrations/ORM/index.js";

// The disconnect state per Channex channel (design note D5 and D7, #506). Channex stays the source of
// truth for whether a channel is active; a row exists only once a host has switched that channel off.

const DISCONNECTING = "DISCONNECTING";

export default class ChannelIntegrationChannelRepository {
  async findByChannexChannelId(channexChannelId) {
    const client = await Database.getInstance();
    const row = await client
      .getRepository(ChannelIntegrationChannel)
      .createQueryBuilder("c")
      .where("c.channexChannelId = :id", { id: channexChannelId })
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

  // Update first, insert only when the channel has no row yet: the unique index on channexChannelId
  // allows one row per channel, so a channel that was switched off before is reused.
  // disconnectRequestedAt stays empty until the worker has sent availability 0 (D5).
  async startDisconnect({ channexChannelId, otaCode, integrationPropertyId, domitsPropertyId, hostId, now }) {
    const client = await Database.getInstance();
    const state = {
      integrationPropertyId,
      domitsPropertyId,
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
      .execute();
    if (updated?.affected > 0) return;

    await client
      .createQueryBuilder()
      .insert()
      .into(ChannelIntegrationChannel)
      .values({ id: randomUUID(), ...state, channexChannelId, createdAt: now })
      .execute();
  }

  // The disconnect worker (D5): oldest first, so a stuck row cannot starve the others.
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

  // Only a row that is still DISCONNECTING moves, so a disconnect that ended in the meantime is never moved back.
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
