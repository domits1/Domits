import { EntitySchema } from "typeorm";
import {
  createRequiredBigIntColumn,
  createRequiredTextColumn,
  createRequiredVarcharColumn,
} from "../../modelSchemaUtils.js";

export const UnifiedMessageTemplate = new EntitySchema({
  name: "UnifiedMessageTemplate",
  tableName: "unified_message_template",
  columns: {
    id: { primary: true, type: "uuid", generated: "uuid" },
    host_id: createRequiredVarcharColumn({ length: 255 }),
    title: createRequiredVarcharColumn({ length: 100 }),
    content: createRequiredTextColumn(),
    created_at: createRequiredBigIntColumn(),
    updated_at: createRequiredBigIntColumn(),
  },
});
