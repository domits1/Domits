import { addDaysToIsoDate } from "../.shared/channelManagement/utils/channexAriDateUtils.js";

const NIGHTS = 750;
const ALL_VILLAS = "all";

export class SiteMinderFullSync {
  constructor({ queue, now = Date.now, logger = console }) {
    Object.assign(this, { queue, now, logger });
  }

  async run({ domitsPropertyId }) {
    const target = typeof domitsPropertyId === "string" ? domitsPropertyId.trim() : "";
    if (!target) {
      throw new Error(`full-sync needs a domitsPropertyId, or "${ALL_VILLAS}"`);
    }

    const villaIds = target === ALL_VILLAS ? await this.queue.listLinkedVillas() : [target];
    let queued = 0;
    const failed = [];
    for (const villaId of villaIds) {
      try {
        queued += (await this.queueVilla(villaId)) ? 1 : 0;
      } catch (error) {
        failed.push(villaId);
        this.logger.error(JSON.stringify({ event: "SITEMINDER_FULL_SYNC_FAILED", domitsPropertyId: villaId, error: error?.message }));
      }
    }
    return { villas: villaIds.length, queued, failed };
  }

  queueVilla(domitsPropertyId) {
    return this.queue.add(domitsPropertyId, this.#nights());
  }

  linkVilla(roomType) {
    return this.queue.linkAndAdd(roomType, this.#nights());
  }

  #nights() {
    const today = new Date(this.now()).toISOString().slice(0, 10);
    return { dateFrom: today, dateTo: addDaysToIsoDate(today, NIGHTS - 1) };
  }
}

export default SiteMinderFullSync;
