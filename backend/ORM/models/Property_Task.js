import { EntitySchema } from "typeorm";

const bigintTransformer = {
    from: (value) => value !== null && value !== undefined ? Number(value) : null,
    to: (value) => value,
};

export const PropertyTask = new EntitySchema({
    name: "PropertyTask",
    tableName: "property_task",
    columns: {
        id: { primary: true, type: "uuid", generated: "uuid" },
        host_id: { type: "varchar", nullable: false },
        property_id: { type: "varchar", nullable: false },
        property_snapshot_label: { type: "varchar", nullable: false },
        title: { type: "varchar", nullable: false },
        type: { type: "varchar", nullable: false },
        description: { type: "text", nullable: true },
status: { type: "varchar", default: "Pending" },
        priority: { type: "varchar", default: "Medium" },
        due_date: { type: "bigint", nullable: true, transformer: bigintTransformer },
        assignee_name: { type: "varchar", nullable: true },
        assignee_team_member_id: { type: "uuid", nullable: true },
        parent_task_id: { type: "uuid", nullable: true },
        completed_date: { type: "bigint", nullable: true, transformer: bigintTransformer },
        escalated_at: { type: "bigint", nullable: true, transformer: bigintTransformer },
        approved_at: { type: "bigint", nullable: true, transformer: bigintTransformer },
        overdue_last_notified_at: { type: "bigint", nullable: true, transformer: bigintTransformer },
        overdue_notify_count: { type: "bigint", nullable: true, transformer: bigintTransformer },
        due_soon_notified_for: { type: "bigint", nullable: true, transformer: bigintTransformer },
        attachments: { type: "text", nullable: true },
        source: { type: "varchar", nullable: true },
        guest_id: { type: "varchar", nullable: true },
        booking_id: { type: "varchar", nullable: true },
        is_legacy: { type: "boolean", default: false },
        created_at: { type: "bigint", nullable: false, transformer: bigintTransformer },
        updated_at: { type: "bigint", nullable: false, transformer: bigintTransformer }
    }
});
