import { ChannelIntegrationAccount } from "database/models/unified/integrations/ChannelIntegrationAccount";
import { ChannelIntegrationRoomType } from "database/models/unified/integrations/ChannelIntegrationRoomType";

import SiteMinderAriOutboxRepository from "../repositories/siteMinderAriOutboxRepository.js";
import { CHANNEX_ARI_CHANGE_TYPE } from "../utils/channexAriOutboxConstants.js";
import { isoDateToCalendarInt } from "../utils/channexAriDateUtils.js";

const SITEMINDER_CHANNEL = "SITEMINDER";

export const isSiteMinderAvailabilityEnabled = (env = process.env) =>
  String(env.SITEMINDER_AVAILABILITY_ENABLED ?? "").trim() === "true";

const todayInt = (now) => isoDateToCalendarInt(new Date(now).toISOString().slice(0, 10));

const readDates = ({ dateFrom, dateTo }) => {
  const from = isoDateToCalendarInt(dateFrom);
  const to = isoDateToCalendarInt(dateTo);
  if (from === null || to === null) throw new Error("dateFrom and dateTo must be dates in YYYY-MM-DD form.");
  return { from, to };
};

export default class SiteMinderAriOutboxWriter {
  constructor({
    outbox = new SiteMinderAriOutboxRepository(),
    now = () => Date.now(),
    isEnabled = () => isSiteMinderAvailabilityEnabled(),
  } = {}) {
    this.outbox = outbox;
    this.now = now;
    this.isEnabled = isEnabled;
  }

  async isLinkedToSiteMinder(manager, domitsPropertyId) {
    const count = await manager
      .getRepository(ChannelIntegrationRoomType)
      .createQueryBuilder("r")
      .innerJoin(ChannelIntegrationAccount, "a", "a.id = r.integrationAccountId")
      .where("r.domitsPropertyId = :d", { d: domitsPropertyId })
      .andWhere("UPPER(r.status) = :s", { s: "ACTIVE" })
      .andWhere("UPPER(a.channel) = :c", { c: SITEMINDER_CHANNEL })
      .getCount();
    return count > 0;
  }

  async enqueueAriChange(manager, { domitsPropertyId, changeTypes, dateFrom, dateTo, source }) {
    if (!this.isEnabled()) return false;
    const types = Array.isArray(changeTypes) ? changeTypes : [];
    if (!types.includes(CHANNEX_ARI_CHANGE_TYPE.AVAILABILITY)) return false;

    const now = this.now();
    const today = todayInt(now);
    const { from, to } = readDates({ dateFrom, dateTo });
    if (to < today) return false;
    if (!(await this.isLinkedToSiteMinder(manager, domitsPropertyId))) return false;

    await this.outbox.insert(manager, {
      domitsPropertyId,
      dateFrom: Math.max(from, today),
      dateTo: to,
      source,
      now,
    });
    return true;
  }
}
