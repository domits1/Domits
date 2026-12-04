import ChannexAriOutboxWriter from "./channexAriOutboxWriter.js";
import SiteMinderAriOutboxWriter from "./siteMinderAriOutboxWriter.js";

export default class AriChangeFanout {
  constructor({ channexWriter = new ChannexAriOutboxWriter(), siteMinderWriter = new SiteMinderAriOutboxWriter() } = {}) {
    this.channexWriter = channexWriter;
    this.siteMinderWriter = siteMinderWriter;
  }

  async enqueueAriChange(manager, change) {
    const channex = await this.channexWriter.enqueueChannexAriChange(manager, change);
    const siteMinder = await this.siteMinderWriter.enqueueAriChange(manager, change);
    return { channex, siteMinder };
  }
}
