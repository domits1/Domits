import { DataSource } from "typeorm";
import { Tables } from "../../.shared/integrations/ORM/util/database/Tables.js";
import { Booking } from "database/models/Booking";
import { Communication_Preferences } from "database/models/Communication_Preferences";
import { Host_Notification_Preferences } from "database/models/Host_Notification_Preferences";
import { Property } from "database/models/Property";
import { UnifiedInboxChannelPreference } from "database/models/unified/messaging/UnifiedInboxChannelPreference";
import { UnifiedMessage } from "database/models/unified/messaging/UnifiedMessage";
import { UnifiedMessageTemplate } from "database/models/unified/messaging/UnifiedMessageTemplate";
import { UnifiedThread } from "database/models/unified/messaging/UnifiedThread";

describe("UnifiedMessaging shared ORM entity registry", () => {
  test("registers every entity used by UnifiedMessaging repositories", async () => {
    const dataSource = new DataSource({
      type: "postgres",
      host: "localhost",
      username: "test",
      password: "test",
      database: "test",
      entities: Tables,
    });
    await dataSource.buildMetadatas();

    [
      Booking,
      Property,
      UnifiedThread,
      UnifiedMessage,
      UnifiedInboxChannelPreference,
      UnifiedMessageTemplate,
      Communication_Preferences,
      Host_Notification_Preferences,
    ].forEach((entity) => {
      expect(dataSource.hasMetadata(entity)).toBe(true);
    });
  });
});
