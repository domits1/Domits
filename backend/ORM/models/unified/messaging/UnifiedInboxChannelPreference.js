import { EntitySchema } from "typeorm";
import {
  createRequiredBigIntColumn,
  createRequiredBooleanColumn,
  createRequiredVarcharColumn,
} from "../../modelSchemaUtils.js";

export const UnifiedInboxChannelPreference = new EntitySchema({
  name: "UnifiedInboxChannelPreference",
  tableName: "unified_inbox_channel_preference",
  columns: {
    id: { primary: true, type: "uuid", generated: "uuid" },
    host_id: createRequiredVarcharColumn({ length: 255 }),
    platform: createRequiredVarcharColumn({ length: 50 }),
    enabled: createRequiredBooleanColumn(),
    updated_at: createRequiredBigIntColumn(),
  },
});
