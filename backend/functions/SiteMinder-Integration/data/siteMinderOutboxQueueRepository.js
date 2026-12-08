import Database from "../.shared/integrations/ORM/index.js";
import { SITEMINDER_ARI_OUTBOX_STATUS as STATUS } from "../.shared/channelManagement/repositories/siteMinderAriOutboxRepository.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_SENT_MS = 30 * DAY_MS;
const KEEP_FAILED_MS = 90 * DAY_MS;
// Aurora DSQL refuses a transaction that changes more than 3,000 rows.
const ROWS_PER_QUERY = 1000;

// For UPDATE and DELETE, TypeORM's raw query returns [rows, rowCount] instead of the rows.
const changedRows = ([rows]) => (Array.isArray(rows) ? rows : []);

// The worker's side of siteminder_ari_outbox. The rows themselves are written by the
// SiteMinderAriOutboxWriter, in the transaction of the booking or calendar change.
export class SiteMinderOutboxQueueRepository {
  async listDueProperties({ now, limit }) {
    const { client, table } = await this.#table();
    const rows = await client.query(
      `SELECT domitspropertyid, MIN(createdat) AS oldest
         FROM ${table}
        WHERE status = $1 AND (nextattemptat IS NULL OR nextattemptat <= $2)
        GROUP BY domitspropertyid
        ORDER BY oldest ASC
        LIMIT $3`,
      [STATUS.PENDING, now, limit]
    );
    return (Array.isArray(rows) ? rows : []).map((row) => row.domitspropertyid);
  }

  async claim(domitsPropertyId, { now }) {
    const { client, table } = await this.#table();
    const answer = await client.query(
      `UPDATE ${table}
          SET status = $1, attemptcount = attemptcount + 1, updatedat = $2
        WHERE id IN (SELECT id FROM ${table}
        WHERE domitspropertyid = $3 AND status = $4 AND (nextattemptat IS NULL OR nextattemptat <= $2)
        ORDER BY createdat ASC
        LIMIT $5) AND status = $4
        RETURNING id, datefrom, dateto, attemptcount`,
      [STATUS.PROCESSING, now, domitsPropertyId, STATUS.PENDING, ROWS_PER_QUERY]
    );
    return changedRows(answer).map((row) => ({
      id: row.id,
      dateFrom: Number(row.datefrom),
      dateTo: Number(row.dateto),
      attemptCount: Number(row.attemptcount),
    }));
  }

  // Rows that were tried often wait longer, so a villa that crashes every run cannot do so all day.
  async recoverStale({ now, staleMs, slowDownAfter, slowDownMs }) {
    const { client, table } = await this.#table();
    const answer = await client.query(
      `UPDATE ${table}
          SET status = $1, updatedat = $2,
              nextattemptat = CASE WHEN attemptcount >= $6 THEN $7::bigint ELSE nextattemptat END
        WHERE id IN (SELECT id FROM ${table}
        WHERE status = $3 AND updatedat <= $4
        LIMIT $5) AND status = $3
        RETURNING domitspropertyid, attemptcount`,
      [STATUS.PENDING, now, STATUS.PROCESSING, now - staleMs, ROWS_PER_QUERY, slowDownAfter, now + slowDownMs]
    );
    return changedRows(answer).map((row) => ({ domitsPropertyId: row.domitspropertyid, attemptCount: Number(row.attemptcount) }));
  }

  markProcessed(ids, { now }) {
    return this.#record(ids, { status: STATUS.PROCESSED, now, processedAt: now });
  }

  markSkipped(ids, { now, reason }) {
    return this.#record(ids, { status: STATUS.SKIPPED, now, reason });
  }

  markFailed(ids, { now, reason }) {
    return this.#record(ids, { status: STATUS.FAILED, now, reason });
  }

  retryLater(ids, { now, reason, nextAttemptAt }) {
    return this.#record(ids, { status: STATUS.PENDING, now, reason, nextAttemptAt });
  }

  async cleanup({ now }) {
    const { client, table } = await this.#table();
    const answer = await client.query(
      `DELETE FROM ${table}
        WHERE id IN (SELECT id FROM ${table}
        WHERE (status = ANY($1) AND updatedat <= $2) OR (status = $3 AND updatedat <= $4)
        LIMIT $5)
        RETURNING id`,
      [[STATUS.PROCESSED, STATUS.SKIPPED], now - KEEP_SENT_MS, STATUS.FAILED, now - KEEP_FAILED_MS, ROWS_PER_QUERY]
    );
    return changedRows(answer).length;
  }

  // Only rows that are still PROCESSING: a run that was declared stale must not overwrite
  // what a later run did with its rows.
  async #record(ids, { status, now, reason = null, nextAttemptAt = null, processedAt = null }) {
    if (ids.length === 0) return 0;
    const { client, table } = await this.#table();
    const answer = await client.query(
      `UPDATE ${table}
          SET status = $1, updatedat = $2, failurereason = $3, nextattemptat = $4,
              processedat = COALESCE($5, processedat)
        WHERE id = ANY($6::uuid[]) AND status = $7
        RETURNING id`,
      [status, now, reason, nextAttemptAt, processedAt, ids, STATUS.PROCESSING]
    );
    return changedRows(answer).length;
  }

  async #table() {
    const client = await Database.getInstance();
    return { client, table: `${client?.options?.schema || "main"}.siteminder_ari_outbox` };
  }
}

export default SiteMinderOutboxQueueRepository;
