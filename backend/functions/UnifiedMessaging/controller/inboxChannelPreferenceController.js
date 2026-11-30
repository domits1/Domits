import { getAuthenticatedUser } from "../auth/authContext.js";
import { safeJson } from "./controllerUtils.js";
import InboxChannelPreferenceRepository from "../data/inboxChannelPreferenceRepository.js";
import InboxChannelPreferenceService from "../business/inboxChannelPreferenceService.js";

export default class InboxChannelPreferenceController {
  constructor(service = new InboxChannelPreferenceService({ repository: new InboxChannelPreferenceRepository() })) {
    this.service = service;
  }

  async get(event) {
    return { statusCode: 200, response: await this.service.get(getAuthenticatedUser(event)) };
  }

  async update(event) {
    return {
      statusCode: 200,
      response: await this.service.update(getAuthenticatedUser(event), safeJson(event?.body)),
    };
  }
}
