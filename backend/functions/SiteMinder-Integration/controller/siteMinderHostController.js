import { resolveAuthenticatedUserId } from "../.shared/channelManagement/utils/channelAuthenticatedUser.js";
import { jsonResponse } from "../util/httpResponse.js";

export class SiteMinderHostController {
  constructor({ getServices, logger = console }) {
    Object.assign(this, { getServices, logger });
  }

  listHotels(event) {
    return this.#run(event, ({ hotelOverview }, userId) => hotelOverview.list({ userId }));
  }

  async #run(event, action) {
    const userId = resolveAuthenticatedUserId(event);
    if (!userId) {
      return jsonResponse(401, { code: "UNAUTHORIZED", message: "Sign in to use SiteMinder" });
    }
    try {
      return jsonResponse(200, await action(await this.getServices(), userId));
    } catch (error) {
      this.logger.error(JSON.stringify({ event: "SITEMINDER_REQUEST_FAILED", name: error.name, message: error.message }));
      return jsonResponse(500, { code: "SITEMINDER_REQUEST_FAILED", message: "Something went wrong. Try again later." });
    }
  }
}

export default SiteMinderHostController;
