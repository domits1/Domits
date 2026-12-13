import Database from "../.shared/integrations/ORM/index.js";
import { Communication_Preferences } from "database/models/Communication_Preferences";
import { Host_Notification_Preferences } from "database/models/Host_Notification_Preferences";

export default class HostNotificationSettingRepository {
  async findForHost(hostId) {
    const client = await Database.getInstance();
    const matrixRow = await client
      .getRepository(Host_Notification_Preferences)
      .findOne({ where: { user_id: hostId } });
    if (matrixRow) return { matrixRow, channelRow: null };

    const channelRow = await client
      .getRepository(Communication_Preferences)
      .findOne({ where: { user_id: hostId, persona: "HOST" } });
    return { matrixRow: null, channelRow };
  }
}
