import Database from "../.shared/integrations/ORM/index.js";
import { qualifyTableName } from "../.shared/channelManagement/utils/channexAriPayloadUtils.js";

export class SiteMinderHostRepository {
  async hasProperties(hostId) {
    const client = await Database.getInstance();
    const rows = await client.query(`SELECT 1 FROM ${qualifyTableName(client, "property")} WHERE hostid = $1 LIMIT 1`, [hostId]);
    return Array.isArray(rows) && rows.length > 0;
  }
}

export default SiteMinderHostRepository;
