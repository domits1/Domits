// What the host sees per OTA on the Distribution tab (design note D7, #506).
// Channex is the source of truth for whether a channel is active; the outbox says whether Domits still
// has changes waiting for the listing. Domits' own channel row (written only when a host switches a
// channel off, D5) wins while that disconnect runs or after it failed.
//
//   row DISCONNECTING          ─▶ DISCONNECTING     (Channex still says active until the worker takes the listing off)
//   row ERROR, not inactive    ─▶ NEEDS_ATTENTION   reason DISCONNECT_FAILED
//   row ACTIVE, inactive       ─▶ NEEDS_ATTENTION   reason DISCONNECTED_OUTSIDE_DOMITS (switched off in Channex)
//   otherwise, Channex: unknown ─▶ UNKNOWN, inactive ─▶ DISCONNECTED, active ─▶ SYNCING or LIVE
export const CHANNEL_LABEL = Object.freeze({
  LIVE: "LIVE",
  SYNCING: "SYNCING",
  DISCONNECTING: "DISCONNECTING",
  DISCONNECTED: "DISCONNECTED",
  NEEDS_ATTENTION: "NEEDS_ATTENTION",
  UNKNOWN: "UNKNOWN",
});

// Why a channel needs the host's attention; the frontend shows its own text per reason.
export const ATTENTION_REASON = Object.freeze({
  DISCONNECTED_OUTSIDE_DOMITS: "DISCONNECTED_OUTSIDE_DOMITS",
  DISCONNECT_FAILED: "DISCONNECT_FAILED",
});

const shown = (label, attentionReason = null) => ({ label, attentionReason });

export const channelDisplayState = ({ rowStatus, isActive, pendingOutbox } = {}) => {
  if (rowStatus === "DISCONNECTING") return shown(CHANNEL_LABEL.DISCONNECTING);
  // A failed switch-off on a channel that is off anyway leaves the host nothing to fix.
  if (rowStatus === "ERROR" && isActive !== false) {
    return shown(CHANNEL_LABEL.NEEDS_ATTENTION, ATTENTION_REASON.DISCONNECT_FAILED);
  }
  // Never guess "Live": when Channex did not say, the host must not think the OTA sells.
  if (typeof isActive !== "boolean") return shown(CHANNEL_LABEL.UNKNOWN);
  // The ACTIVE row remembers the channel was connected, so inactive now means it was switched off in Channex.
  if (!isActive && rowStatus === "ACTIVE") {
    return shown(CHANNEL_LABEL.NEEDS_ATTENTION, ATTENTION_REASON.DISCONNECTED_OUTSIDE_DOMITS);
  }
  if (!isActive) return shown(CHANNEL_LABEL.DISCONNECTED);
  return shown(pendingOutbox ? CHANNEL_LABEL.SYNCING : CHANNEL_LABEL.LIVE);
};

export const channelDisplayLabel = (input) => channelDisplayState(input).label;
