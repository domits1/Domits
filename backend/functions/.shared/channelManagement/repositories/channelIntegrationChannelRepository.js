import { randomUUID } from "node:crypto";

import { ChannelIntegrationChannel } from "database/models/unified/integrations/ChannelIntegrationChannel";

import Database from "../../integrations/ORM/index.js";

// The disconnect state per Channex channel (design note D5 and D7, #506). Channex stays the source of
// truth for whether a channel is active; a row exists only once a host has switched that channel off.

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
      status: "DISCONNECTING",
      lastErrorCode: null,
      disconnectRequestedAt: null,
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
}
