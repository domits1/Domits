import { buildForwardSyncRange } from "./channexAriOutboxWriter.js";
import { CHANNEX_ARI_OUTBOX_DEFAULTS } from "../utils/channexAriOutboxConstants.js";

// Switches one OTA off for one listing (design note D5, #506). The route only marked the row DISCONNECTING;
// the outbox worker calls this every minute, under the same listing lock as its own sends.
//
//   disconnectRequestedAt empty ─▶ close: availability 0 for the listing's room types (all OTAs, ~2 min;
//                                  the outbox holds the listing's rows meanwhile)
//   ≥ 60 s after the close     ─▶ take off: this listing's mappings removed, then its property removed from
//                                  the channel, or the channel deactivated when no other property is left
//   ─▶ full sync queued (the other OTAs reopen), row DISCONNECTED
//   channel deleted in Channex ─▶ nothing left to take off: full sync queued, row DISCONNECTED
//   failure ─▶ retry next run; not retryable or the 8th attempt ─▶ full sync, row ERROR, logged

const MAX_ATTEMPTS = 8;
// Channex support (18 Nov): wait about a minute after availability 0 before disconnecting.
const WAIT_AFTER_CLOSE_MS = 60_000;
const ROWS_PER_RUN = 10;
const CHANNEL_GONE = "CHANNEX_CHANNEL_404";

// Channex replaces a channel's mapping set as a whole, so two listings of one Airbnb channel taken off at once
// would overwrite each other's change. The prefix keeps the key apart from the listing ids in the same lock table.
const channelLockKey = (channexChannelId) => `channel:${channexChannelId}`;

const OUTCOME = Object.freeze({
  CLOSED: "CLOSED",
  WAITING: "WAITING",
  DISCONNECTED: "DISCONNECTED",
  RETRY: "RETRY",
  ERROR: "ERROR",
  LOCKED: "LOCKED",
  THREW: "THREW",
});

const isClientError = (status) => status >= 400 && status < 500 && status !== 429;

// A 2xx with a warning means Channex ignored the change (#4083): the dates are not closed, and sending the
// same values again will not change that.
const closeFailure = (pushed) => {
  const results = Array.isArray(pushed?.results) ? pushed.results : [];
  if (results.some((result) => result?.warnings?.length)) return { retryable: false, errorCode: "CHANNEX_WARNING" };
  const failed = results.find((result) => !result?.success);
  if (pushed?.success && !failed) return null;
  return {
    retryable: !isClientError(failed?.httpStatus),
    errorCode: failed?.errorCode || "CHANNEX_AVAILABILITY_PUSH_FAILED",
  };
};

export default class ChannexChannelDisconnectWorker {
  constructor({
    channels,
    props,
    accounts,
    roomTypes,
    ratePlans,
    credentialStore,
    channex,
    queueFullSync,
    locks,
    now = Date.now,
    log = console,
  }) {
    Object.assign(this, {
      channels,
      props,
      accounts,
      roomTypes,
      ratePlans,
      credentialStore,
      channex,
      queueFullSync,
      locks,
      now,
      log,
    });
  }

  async run({ deadline }) {
    const outcomes = {};
    if (this.now() >= deadline) return outcomes;
    const rows = await this.channels.listDisconnecting(ROWS_PER_RUN);
    for (const row of rows) {
      if (this.now() >= deadline) break;
      const outcome = await this.processRowSafely(row);
      outcomes[outcome] = (outcomes[outcome] || 0) + 1;
    }
    return outcomes;
  }

  // One row's unexpected error must not stop the others. It counts as an attempt, so a repeating error ends in
  // ERROR instead of holding the listing, closed on every OTA, forever.
  async processRowSafely(row) {
    try {
      return await this.processRow(row);
    } catch (error) {
      this.logThrown(row, error);
      try {
        await this.recordFailure(row, { retryable: true, errorCode: "UNEXPECTED_ERROR" });
      } catch (recordError) {
        this.logThrown(row, recordError);
      }
      return OUTCOME.THREW;
    }
  }

  logThrown(row, error) {
    this.log.error(
      JSON.stringify({
        event: "CHANNEX_CHANNEL_DISCONNECT_THREW",
        domitsPropertyId: row.domitsPropertyId,
        channexChannelId: row.channexChannelId,
        error: error?.message,
      })
    );
  }

  async processRow(row) {
    const listing = await this.readListing(row);
    if (listing.failure) return this.recordFailure(row, listing.failure);
    if (!(await this.locks.tryLock(listing.accountId, row.domitsPropertyId))) return OUTCOME.LOCKED;
    try {
      if (row.disconnectRequestedAt === null || row.disconnectRequestedAt === undefined) {
        return await this.close(row, listing);
      }
      if (this.now() - row.disconnectRequestedAt < WAIT_AFTER_CLOSE_MS) return OUTCOME.WAITING;
      return await this.takeOffUnderChannelLock(row, listing);
    } finally {
      await this.locks.unlock(listing.accountId, row.domitsPropertyId);
    }
  }

  async takeOffUnderChannelLock(row, listing) {
    const key = channelLockKey(row.channexChannelId);
    if (!(await this.locks.tryLock(listing.accountId, key))) return OUTCOME.LOCKED;
    try {
      return await this.takeOff(row, listing);
    } finally {
      await this.locks.unlock(listing.accountId, key);
    }
  }

  async readListing(row) {
    const mappings = await this.props.listActiveByDomitsPropertyId(row.domitsPropertyId);
    const mapping = mappings.find((candidate) => candidate.id === row.integrationPropertyId);
    if (!mapping?.externalPropertyId) return { failure: { retryable: false, errorCode: "NOT_MAPPED" } };

    const account = await this.accounts.getById(mapping.integrationAccountId);
    let secret = null;
    try {
      secret = account ? await this.credentialStore.readSecretOrNull(account.credentialsRef) : null;
    } catch {
      return { failure: { retryable: true, errorCode: "CHANNEX_SECRET_UNAVAILABLE" } };
    }
    if (!secret?.apiKey) return { failure: { retryable: true, errorCode: "MISSING_API_KEY" } };

    const [roomTypes, ratePlans] = await Promise.all([
      this.roomTypes.listByAccountId(account.id),
      this.ratePlans.listByAccountId(account.id),
    ]);
    const roomTypeIds = roomTypes
      .filter((roomType) => roomType.externalPropertyId === mapping.externalPropertyId)
      .map((roomType) => roomType.externalRoomTypeId);
    const ratePlanIds = ratePlans
      .filter((ratePlan) => roomTypeIds.includes(ratePlan.externalRoomTypeId))
      .map((ratePlan) => ratePlan.externalRatePlanId);
    return { accountId: account.id, secret, externalPropertyId: mapping.externalPropertyId, roomTypeIds, ratePlanIds };
  }

  async close(row, listing) {
    if (!listing.roomTypeIds.length) return this.recordFailure(row, { retryable: false, errorCode: "NO_ROOM_TYPE" });
    const { dateFrom, dateTo } = buildForwardSyncRange(this.now());
    const groups = listing.roomTypeIds.map((roomTypeId) => ({
      externalPropertyId: listing.externalPropertyId,
      externalRoomTypeId: roomTypeId,
      values: [
        {
          property_id: listing.externalPropertyId,
          room_type_id: roomTypeId,
          date_from: dateFrom,
          date_to: dateTo,
          availability: 0,
        },
      ],
    }));
    // pushAvailability has no timeout of its own; a hanging call would outlive the Lambda and keep the lock.
    const pushed = await this.channex.pushAvailability(listing.secret, groups, {
      requestTimeoutMs: CHANNEX_ARI_OUTBOX_DEFAULTS.PROVIDER_REQUEST_TIMEOUT_MS,
    });
    const failure = closeFailure(pushed);
    if (failure) return this.recordFailure(row, failure);
    await this.channels.markClosed(row.id, this.now());
    return OUTCOME.CLOSED;
  }

  async takeOff(row, listing) {
    const read = await this.channex.getChannel(listing.secret, row.channexChannelId);
    if (read.errorCode === CHANNEL_GONE) return this.finish(row);
    if (!read.success) return this.recordFailure(row, read);
    const { channel } = read;
    const ours = new Set(listing.ratePlanIds);
    const stillMapped = channel.ratePlanMappings.some((mapping) => ours.has(mapping.ratePlanId));
    const onChannel = channel.propertyIds.includes(listing.externalPropertyId);
    // When unsure, never switch off more than the host asked: an unreadable property list could make a shared
    // channel look empty, and deactivating it would take the host's other listings off this OTA too.
    if (!channel.propertyIds.length || (stillMapped && !onChannel)) {
      return this.recordFailure(row, { retryable: false, errorCode: "CHANNEX_CHANNEL_PROPERTIES_UNKNOWN" });
    }

    // Channex replaces the mapping set as a whole, so a mapping the host adds between this read and the write
    // would be lost. The read comes right before the write to keep that gap short; accepted in D5 (2 Dec).
    if (stillMapped) {
      const unmapped = await this.channex.updateChannel(listing.secret, row.channexChannelId, {
        channelCode: channel.channelCode,
        ratePlanMappings: channel.ratePlanMappings.map((mapping) =>
          ours.has(mapping.ratePlanId) ? { ...mapping, settings: null } : mapping
        ),
      });
      if (!unmapped.success) return this.recordFailure(row, unmapped);
    }

    if (onChannel) {
      const detached = await this.detachProperty(row, listing, channel);
      if (!detached.success) return this.recordFailure(row, detached);
    }

    return this.finish(row);
  }

  async finish(row) {
    await this.queueFullSync(row.domitsPropertyId);
    await this.channels.markDisconnected(row.id, this.now());
    return OUTCOME.DISCONNECTED;
  }

  // Called only while the listing is on the channel. Deactivate only a channel that carries nothing else:
  // deactivating a shared one would switch the host's other listings off too.
  async detachProperty(row, listing, channel) {
    const otherProperties = channel.propertyIds.filter((id) => id !== listing.externalPropertyId);
    if (!otherProperties.length) return this.channex.deactivateChannel(listing.secret, row.channexChannelId);
    return this.channex.updateChannel(listing.secret, row.channexChannelId, {
      channelCode: channel.channelCode,
      propertyIds: otherProperties,
    });
  }

  // ERROR ends the outbox hold, so the full sync is queued first: the other OTAs must not stay closed.
  async recordFailure(row, failure) {
    const errorCode = failure.errorCode || "CHANNEX_DISCONNECT_FAILED";
    const giveUp = !failure.retryable || (row.attemptCount ?? 0) + 1 >= MAX_ATTEMPTS;
    if (!giveUp) {
      await this.channels.recordRetry(row.id, errorCode, this.now());
      return OUTCOME.RETRY;
    }
    await this.queueFullSync(row.domitsPropertyId);
    await this.channels.markError(row.id, errorCode, this.now());
    this.log.error(
      JSON.stringify({
        event: "CHANNEX_CHANNEL_DISCONNECT_FAILED",
        domitsPropertyId: row.domitsPropertyId,
        channexChannelId: row.channexChannelId,
        otaCode: row.otaCode,
        errorCode,
        attempts: (row.attemptCount ?? 0) + 1,
      })
    );
    return OUTCOME.ERROR;
  }
}
