import { ChannelIntegrationAccount } from "database/models/unified/integrations/ChannelIntegrationAccount";
import { ChannelIntegrationRoomType } from "database/models/unified/integrations/ChannelIntegrationRoomType";

import Database from "../.shared/integrations/ORM/index.js";
import IntegrationRoomTypeRepository from "../.shared/integrations/repositories/integrationRoomTypeRepository.js";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import SiteMinderAriOutboxWriter from "../.shared/channelManagement/services/siteMinderAriOutboxWriter.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";
import { CHANNEX_ARI_CHANGE_TYPE } from "../.shared/channelManagement/utils/channexAriOutboxConstants.js";
import { SITEMINDER_CHANNEL } from "../util/siteMinderConfig.js";

export class SiteMinderFullSyncRepository {
  constructor({ writer = new SiteMinderAriOutboxWriter(), roomTypes = new IntegrationRoomTypeRepository() } = {}) {
    this.writer = writer;
    this.roomTypes = roomTypes;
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

  add(domitsPropertyId, nights) {
    return this.#inTransaction((manager) => this.#enqueue(manager, domitsPropertyId, nights));
  }

  linkAndAdd(roomType, nights) {
    return this.#inTransaction(async (manager) => {
      await this.roomTypes.upsert(roomType, { manager });
      return this.#enqueue(manager, roomType.domitsPropertyId, nights);
    });
  }

  #enqueue(manager, domitsPropertyId, { dateFrom, dateTo }) {
    return this.writer.enqueueAriChange(manager, {
      domitsPropertyId,
      changeTypes: [CHANNEX_ARI_CHANGE_TYPE.AVAILABILITY],
      dateFrom,
      dateTo,
      source: ARI_CHANGE_SOURCE.GO_LIVE,
    });
  }

  async #inTransaction(work) {
    const client = await Database.getInstance();
    return withDsqlRetry(() => client.transaction(work));
  }
}

export default SiteMinderFullSyncRepository;
