import { nextRetryDelayMs } from "../.shared/channelManagement/utils/channexAriOutboxPlanning.js";
import { isDsqlConflict } from "../.shared/dsqlRetry.js";
import { SITEMINDER_CHANNEL } from "../util/siteMinderConfig.js";
import { datesOfRows, toAvailabilityItems, villaNights } from "../util/villaAvailability.js";
import { describeAvailabilityFailure } from "./availabilityFailure.js";

const VILLAS_PER_RUN = 25;
// The last villa may still take one SiteMinder call of 10 seconds, so a run ends within its minute.
const START_VILLAS_FOR_MS = 40_000;
// Longer than a run can take, so rows and locks of a run that is still alive are never taken over.
const STALE_MS = 5 * 60 * 1000;
const QUIET_TRIES = 5;
const STUCK_WAIT_MS = 60 * 60 * 1000;

const isActive = (row) => String(row?.status ?? "").toUpperCase() === "ACTIVE";
const lockName = (villaId) => `siteminder_ari:${villaId}`;
const idsOf = (rows) => rows.map(({ id }) => id);

// Sends the availability of changed villas to SiteMinder:
//
//   rows due ──▶ room type of the villa ──none──▶ SKIPPED
//                      │
//                 lock the villa ──taken──▶ next run
//                      │
//                 claim the rows, then read the villa ──▶ SiteMinder ──▶ PROCESSED
//                                                            ├─ refused ──▶ FAILED
//                                                            └─ anything else ──▶ PENDING, tried again later
//
// The rows say which nights changed, never to what: the villa is read after the claim, so a change made
// in between has a row of its own. The lock keeps an older answer from landing after a newer one.
export class SiteMinderAvailabilityWorker {
  constructor({ queue, villas, inventory, locks, accounts, props, roomTypes, now = Date.now, random = Math.random, logger = console }) {
    Object.assign(this, { queue, villas, inventory, locks, accounts, props, roomTypes, now, random, logger });
  }

  async run() {
    const startedAt = this.now();
    const { recovered, stuck } = await this.#recover(startedAt);
    const summary = {
      recovered,
      villas: 0,
      sent: 0,
      skipped: 0,
      busy: 0,
      retryLater: 0,
      failed: 0,
      errors: 0,
      needsAttention: stuck,
      stoppedEarly: false,
      cleaned: 0,
    };

    for (const villaId of await this.queue.listDueProperties({ now: startedAt, limit: VILLAS_PER_RUN })) {
      if (summary.stoppedEarly || this.now() - startedAt > START_VILLAS_FOR_MS) {
        summary.stoppedEarly = true;
        break;
      }
      const { outcome, needsAttention = false, stopRun = false } = await this.#handle(villaId);
      summary.villas += 1;
      summary[outcome] += 1;
      summary.needsAttention += needsAttention ? 1 : 0;
      summary.stoppedEarly = stopRun;
    }

    summary.cleaned = await this.queue.cleanup({ now: this.now() });
    this.logger.info(JSON.stringify({ event: "SITEMINDER_AVAILABILITY_RUN", ...summary }));
    return summary;
  }

  async #recover(now) {
    const rows = await this.queue.recoverStale({ now, staleMs: STALE_MS, slowDownAfter: QUIET_TRIES, slowDownMs: STUCK_WAIT_MS });
    const stuck = new Set(rows.filter(({ attemptCount }) => attemptCount >= QUIET_TRIES).map(({ domitsPropertyId }) => domitsPropertyId));
    for (const domitsPropertyId of stuck) {
      this.logger.error(JSON.stringify({ event: "SITEMINDER_AVAILABILITY_STUCK", domitsPropertyId }));
    }
    return { recovered: rows.length, stuck: stuck.size };
  }

  async #handle(villaId) {
    try {
      const roomTypes = await this.#roomTypesOf(villaId);
      if (roomTypes.length === 0) {
        await this.queue.markSkipped(idsOf(await this.#claim(villaId)), { now: this.now(), reason: "NOT_LINKED" });
        return { outcome: "skipped" };
      }
      if (roomTypes.length > 1) {
        await this.queue.markFailed(idsOf(await this.#claim(villaId)), { now: this.now(), reason: "SITEMINDER_ROOM_TYPE_AMBIGUOUS" });
        return { outcome: "failed", needsAttention: true };
      }
      return await this.#withLock(roomTypes[0].integrationAccountId, villaId, () => this.#send(roomTypes[0], villaId));
    } catch (error) {
      if (isDsqlConflict(error)) {
        return { outcome: "busy" };
      }
      this.logger.error(JSON.stringify({ event: "SITEMINDER_AVAILABILITY_ERROR", domitsPropertyId: villaId, error: error?.message }));
      return { outcome: "errors", needsAttention: true };
    }
  }

  async #roomTypesOf(villaId) {
    const found = [];
    for (const property of await this.props.listActiveByDomitsPropertyId(villaId)) {
      const account = await this.accounts.getById(property.integrationAccountId);
      if (account?.channel === SITEMINDER_CHANNEL) {
        const rows = await this.roomTypes.listByAccountId(account.id);
        found.push(
          ...rows
            .filter((row) => row.domitsPropertyId === villaId && row.externalPropertyId === property.externalPropertyId && isActive(row))
            .map((row) => ({ ...row, integrationAccountId: account.id }))
        );
      }
    }
    return found;
  }

  #claim(villaId) {
    return this.queue.claim(villaId, { now: this.now() });
  }

  async #withLock(accountId, villaId, work) {
    const { acquired } = await this.locks.tryAcquireLock(accountId, lockName(villaId), { staleBeforeMs: this.now() - STALE_MS });
    if (!acquired) {
      return { outcome: "busy" };
    }
    try {
      return await work();
    } finally {
      await this.#unlock(accountId, villaId);
    }
  }

  async #unlock(accountId, villaId) {
    try {
      await this.locks.releaseLock(accountId, lockName(villaId));
    } catch (error) {
      this.logger.error(JSON.stringify({ event: "SITEMINDER_AVAILABILITY_LOCK_KEPT", domitsPropertyId: villaId, error: error?.message }));
    }
  }

  async #send(roomType, villaId) {
    const rows = await this.#claim(villaId);
    if (rows.length === 0) {
      return { outcome: "busy" };
    }
    try {
      const dates = datesOfRows(rows, new Date(this.now()).toISOString().slice(0, 10));
      if (dates.length === 0) {
        await this.queue.markSkipped(idsOf(rows), { now: this.now(), reason: "DATES_PASSED" });
        return { outcome: "skipped" };
      }
      const nights = villaNights({ dates, ...(await this.villas.read(villaId, dates)) });
      await this.inventory.pushAvailability({
        hotelCode: roomType.externalPropertyId,
        items: toAvailabilityItems(roomType.externalRoomTypeId, nights),
      });
      await this.queue.markProcessed(idsOf(rows), { now: this.now() });
      return { outcome: "sent" };
    } catch (error) {
      return this.#recordFailure(villaId, rows, error);
    }
  }

  async #recordFailure(villaId, rows, error) {
    const { isFinal, reason, needsAttention, affectsEveryVilla } = describeAvailabilityFailure(error);
    this.logger.warn(
      JSON.stringify({ event: "SITEMINDER_AVAILABILITY_NOT_SENT", domitsPropertyId: villaId, reason, error: error?.message })
    );
    const now = this.now();
    if (isFinal) {
      await this.queue.markFailed(idsOf(rows), { now, reason });
      return { outcome: "failed", needsAttention: true };
    }
    const tries = Math.max(...rows.map(({ attemptCount }) => attemptCount));
    await this.queue.retryLater(idsOf(rows), { now, reason, nextAttemptAt: now + nextRetryDelayMs(tries, this.random) });
    return { outcome: "retryLater", needsAttention: needsAttention || tries >= QUIET_TRIES, stopRun: affectsEveryVilla };
  }
}

export default SiteMinderAvailabilityWorker;
