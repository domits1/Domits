import { EntitySchema } from "typeorm";
import {
  createRequiredBigIntColumn,
  createRequiredTextColumn,
  createRequiredVarcharColumn,
} from "./modelSchemaUtils.js";

export const Owner_Statement_Snapshot = new EntitySchema({
  name: "Owner_Statement_Snapshot",
  tableName: "owner_statement_snapshot",
  columns: {
    id: { primary: true, type: "uuid", generated: "uuid" },
    host_id: createRequiredVarcharColumn({ length: 255 }),
    owner_id: { type: "uuid", nullable: false },
    property_scope: createRequiredTextColumn(),
    period_start_ms: createRequiredBigIntColumn(),
    period_end_ms: createRequiredBigIntColumn(),
    currency: createRequiredVarcharColumn({ length: 3 }),
    policy_version: createRequiredVarcharColumn({ length: 100 }),
    snapshot_type: createRequiredVarcharColumn({ length: 50 }),
    snapshot_version: { type: "int", nullable: false },
    status: createRequiredVarcharColumn({ length: 20 }),
    idempotency_key: createRequiredVarcharColumn({ length: 255 }),
    snapshot_data: createRequiredTextColumn(),
    generated_at_ms: createRequiredBigIntColumn(),
    created_at: createRequiredBigIntColumn(),
  },
  indices: [
    {
      name: "owner_statement_snapshot_host_idempotency_unique",
      columns: ["host_id", "idempotency_key"],
      unique: true,
    },
    {
      name: "owner_statement_snapshot_owner_period_idx",
      columns: ["host_id", "owner_id", "period_start_ms", "id"],
    },
  ],
  checks: [
    { name: "owner_statement_snapshot_period_check", expression: "period_end_ms > period_start_ms" },
    { name: "owner_statement_snapshot_version_check", expression: "snapshot_version > 0" },
  ],
});
