import { ChannelIntegrationAccount } from "database/models/unified/integrations/ChannelIntegrationAccount";
import { ChannelIntegrationRoomType } from "database/models/unified/integrations/ChannelIntegrationRoomType";

import SiteMinderAriOutboxRepository from "../repositories/siteMinderAriOutboxRepository.js";
import { STOP_SELL_CHANGE } from "../utils/ariChangeConstants.js";
import { CHANNEX_ARI_CHANGE_TYPE } from "../utils/channexAriOutboxConstants.js";
import { isoDateToCalendarInt } from "../utils/channexAriDateUtils.js";

const SITEMINDER_CHANNEL = "SITEMINDER";
const TYPES_THAT_OPEN_OR_CLOSE = new Set([CHANNEX_ARI_CHANGE_TYPE.AVAILABILITY, STOP_SELL_CHANGE]);

export const isSiteMinderAvailabilityEnabled = (env = process.env) =>
  String(env.SITEMINDER_AVAILABILITY_ENABLED ?? "").trim() === "true";

const todayInt = (now) => isoDateToCalendarInt(new Date(now).toISOString().slice(0, 10));

const readDate = (value) => isoDateToCalendarInt(String(value ?? "").slice(0, 10));

let switchReported = false;

const reportSwitchOnce = (env, logger) => {
  if (switchReported) return;
  switchReported = true;
  logger.info(
    JSON.stringify({
      event: "SITEMINDER_AVAILABILITY_SWITCH",
      enabled: isSiteMinderAvailabilityEnabled(env),
      rawValue: env.SITEMINDER_AVAILABILITY_ENABLED ?? null,
    })
  );
};

export default class SiteMinderAriOutboxWriter {
  constructor({
    outbox = new SiteMinderAriOutboxRepository(),
    now = () => Date.now(),
    env = process.env,
    isEnabled = () => isSiteMinderAvailabilityEnabled(env),
    logger = console,
  } = {}) {
    this.outbox = outbox;
    this.now = now;
    this.isEnabled = isEnabled;
    reportSwitchOnce(env, logger);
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
    if (!types.some((type) => TYPES_THAT_OPEN_OR_CLOSE.has(type))) return false;

    const now = this.now();
    const today = todayInt(now);
    const from = readDate(dateFrom);
    const to = readDate(dateTo);
    const datesReadable = from !== null && to !== null;
    if (datesReadable && to < today) return false;
    if (!(await this.isLinkedToSiteMinder(manager, domitsPropertyId))) return false;
    if (!datesReadable) throw new Error("dateFrom and dateTo must be dates in YYYY-MM-DD form.");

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
