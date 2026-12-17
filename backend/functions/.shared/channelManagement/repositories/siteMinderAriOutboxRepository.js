import { SiteMinderAriOutbox } from "database/models/channelManagement/SiteMinderAriOutbox";

import { ARI_CHANGE_SOURCE } from "../utils/ariChangeConstants.js";

export const SITEMINDER_ARI_OUTBOX_STATUS = Object.freeze({
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  PROCESSED: "PROCESSED",
  SKIPPED: "SKIPPED",
  FAILED: "FAILED",
});

const KNOWN_SOURCES = new Set(Object.values(ARI_CHANGE_SOURCE));

const isDateInt = (value) => Number.isInteger(value) && value >= 19700101 && value <= 99991231;

const validate = ({ domitsPropertyId, dateFrom, dateTo, source }) => {
  const propertyId = typeof domitsPropertyId === "string" ? domitsPropertyId.trim() : "";
  if (!propertyId) throw new Error("domitsPropertyId is required.");
  for (const [field, value] of [["dateFrom", dateFrom], ["dateTo", dateTo]]) {
    if (!isDateInt(value)) throw new Error(`${field} must be an integer date in YYYYMMDD form.`);
  }
  if (dateTo < dateFrom) throw new Error("dateTo must not be before dateFrom.");
  if (!KNOWN_SOURCES.has(source)) throw new Error("source must be one of the ARI change sources.");
  return propertyId;
};

export default class SiteMinderAriOutboxRepository {
  async insert(manager, { domitsPropertyId, dateFrom, dateTo, source, now = Date.now() }) {
    const propertyId = validate({ domitsPropertyId, dateFrom, dateTo, source });

    await manager
      .createQueryBuilder()
      .insert()
      .into(SiteMinderAriOutbox)
      .values({
        domitsPropertyId: propertyId,
        dateFrom,
        dateTo,
        source,
        status: SITEMINDER_ARI_OUTBOX_STATUS.PENDING,
        attemptCount: 0,
        nextAttemptAt: null,
        failureReason: null,
        createdAt: now,
        updatedAt: now,
        processedAt: null,
      })
      .execute();
  }
}
