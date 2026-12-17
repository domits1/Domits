import ChannexAriOutboxWriter from "./channexAriOutboxWriter.js";
import SiteMinderAriOutboxWriter from "./siteMinderAriOutboxWriter.js";
import { STOP_SELL_CHANGE } from "../utils/ariChangeConstants.js";

const withoutStopSell = (change) => ({
  ...change,
  changeTypes: (change.changeTypes ?? []).filter((type) => type !== STOP_SELL_CHANGE),
});

export default class AriChangeFanout {
  constructor({ channexWriter = new ChannexAriOutboxWriter(), siteMinderWriter = new SiteMinderAriOutboxWriter() } = {}) {
    this.channexWriter = channexWriter;
    this.siteMinderWriter = siteMinderWriter;
  }

  async enqueueAriChange(manager, change) {
    const channex = await this.channexWriter.enqueueChannexAriChange(manager, withoutStopSell(change));
    const siteMinder = await this.siteMinderWriter.enqueueAriChange(manager, change);
    return { channex, siteMinder };
  }
}
