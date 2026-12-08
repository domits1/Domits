import { ChannelIntegrationAccount } from "database/models/unified/integrations/ChannelIntegrationAccount";
import { ChannelIntegrationRoomType } from "database/models/unified/integrations/ChannelIntegrationRoomType";

import Database from "../.shared/integrations/ORM/index.js";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import SiteMinderAriOutboxWriter from "../.shared/channelManagement/services/siteMinderAriOutboxWriter.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";
import { CHANNEX_ARI_CHANGE_TYPE } from "../.shared/channelManagement/utils/channexAriOutboxConstants.js";
import { SITEMINDER_CHANNEL } from "../util/siteMinderConfig.js";

export class SiteMinderFullSyncRepository {
  constructor({ writer = new SiteMinderAriOutboxWriter() } = {}) {
    this.writer = writer;
  }

  async listLinkedVillas() {
    const client = await Database.getInstance();
    const rows = await client
      .getRepository(ChannelIntegrationRoomType)
      .createQueryBuilder("r")
      .select(["r.id", "r.domitsPropertyId"])
      .innerJoin(ChannelIntegrationAccount, "a", "a.id = r.integrationAccountId")
      .where("UPPER(r.status) = :s", { s: "ACTIVE" })
      .andWhere("UPPER(a.channel) = :c", { c: SITEMINDER_CHANNEL })
      .getMany();
    return [...new Set(rows.map(({ domitsPropertyId }) => domitsPropertyId))];
  }

  async add(domitsPropertyId, { dateFrom, dateTo }) {
    const client = await Database.getInstance();
    const change = {
      domitsPropertyId,
      changeTypes: [CHANNEX_ARI_CHANGE_TYPE.AVAILABILITY],
      dateFrom,
      dateTo,
      source: ARI_CHANGE_SOURCE.GO_LIVE,
    };
    return withDsqlRetry(() => client.transaction((manager) => this.writer.enqueueAriChange(manager, change)));
  }
}

export default SiteMinderFullSyncRepository;
