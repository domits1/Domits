import { resolveAuthenticatedUserId } from "../.shared/channelManagement/utils/channelAuthenticatedUser.js";
import { errorResponse, jsonResponse } from "../util/httpResponse.js";

const parseObject = (body) => {
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

export class SiteMinderHostController {
  constructor({ getServices, logger = console }) {
    Object.assign(this, { getServices, logger });
  }

  listHotels(event) {
    return this.#run(event, async (getServices, userId) => {
      const { hotelOverview } = await getServices();
      return jsonResponse(200, await hotelOverview.list({ userId }));
    });
  }

  linkVilla(event) {
    return this.#run(event, async (getServices, userId) => {
      const body = parseObject(event.body);
      if (!body) {
        return jsonResponse(400, { code: "SITEMINDER_MAPPING_INVALID", message: "The request body must be a JSON object" });
      }
      const { hotelCode, roomTypeCode, domitsPropertyId } = body;
      const { mapping } = await getServices();
      return jsonResponse(200, await mapping.syncRoomType({ userId, hotelCode, roomTypeCode, domitsPropertyId }));
    });
  }

  async #run(event, action) {
    const userId = resolveAuthenticatedUserId(event);
    if (!userId) {
      return jsonResponse(401, { code: "UNAUTHORIZED", message: "Sign in to use SiteMinder" });
    }
    try {
      return await action(this.getServices, userId);
    } catch (error) {
      const response = errorResponse(error);
      if (response.statusCode >= 500) {
        const { name, message, status = null, traceToken = null } = error;
        this.logger.error(JSON.stringify({ event: "SITEMINDER_REQUEST_FAILED", name, message, status, traceToken }));
      }
      return response;
    }
  }
}

export default SiteMinderHostController;
