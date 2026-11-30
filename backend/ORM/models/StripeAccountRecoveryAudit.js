import { EntitySchema } from "typeorm";

const bigintNumber = {
  type: "bigint",
  transformer: {
    from: (value) => (value === null || value === undefined ? value : Number(value)),
    to: (value) => value,
  },
};

export const StripeAccountRecoveryAudit = new EntitySchema({
  name: "StripeAccountRecoveryAudit",
  tableName: "stripe_account_recovery_audit",
  columns: {
    id: { primary: true, type: "uuid", generated: "uuid" },
    user_id: { type: "varchar", length: 255, nullable: false },
    previous_account_id: { type: "varchar", length: 255, nullable: false },
    new_account_id: { type: "varchar", length: 255, nullable: false },
    stripe_request_id: { type: "varchar", length: 255, nullable: true },
    created_at: { ...bigintNumber, nullable: false },
  },
});
