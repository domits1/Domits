import { EntitySchema } from "typeorm";

const bigintNumber = {
  type: "bigint",
  transformer: {
    from: (value) => (value === null || value === undefined ? value : Number(value)),
    to: (value) => value,
  },
};

export const SiteMinderAriOutbox = new EntitySchema({
  name: "SiteMinderAriOutbox",
  tableName: "siteminder_ari_outbox",
  columns: {
    id: { primary: true, type: "uuid", generated: "uuid" },
    domitsPropertyId: { name: "domitspropertyid", type: "varchar", length: 255, nullable: false },
    dateFrom: { name: "datefrom", type: "int", nullable: false },
    dateTo: { name: "dateto", type: "int", nullable: false },
    source: { type: "varchar", length: 30, nullable: false },
    status: { type: "varchar", length: 20, nullable: false, default: "PENDING" },
    attemptCount: { name: "attemptcount", type: "int", nullable: false, default: 0 },
    nextAttemptAt: { name: "nextattemptat", ...bigintNumber, nullable: true },
    failureReason: { name: "failurereason", type: "text", nullable: true },
    createdAt: { name: "createdat", ...bigintNumber, nullable: false },
    updatedAt: { name: "updatedat", ...bigintNumber, nullable: false },
    processedAt: { name: "processedat", ...bigintNumber, nullable: true },
  },
});
