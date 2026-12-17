import Database from "../.shared/integrations/ORM/index.js";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import { UnifiedInboxChannelPreference } from "database/models/unified/messaging/UnifiedInboxChannelPreference";

export default class InboxChannelPreferenceRepository {
  async listForHost(hostId) {
    const client = await Database.getInstance();
    return client.getRepository(UnifiedInboxChannelPreference).find({ where: { host_id: hostId } });
  }

  async saveForHost(hostId, choices, now = Date.now()) {
    const client = await Database.getInstance();
    const rows = choices.map(({ platform, enabled }) => ({ host_id: hostId, platform, enabled, updated_at: now }));
    await withDsqlRetry(() =>
      client
        .createQueryBuilder()
        .insert()
        .into(UnifiedInboxChannelPreference)
        .values(rows)
        .orUpdate(["enabled", "updated_at"], ["host_id", "platform"])
        .execute()
    );
    return this.listForHost(hostId);
  }
}
