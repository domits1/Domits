// What the host sees per OTA on the Distribution tab (design note D7, #506).
// Channex is the source of truth for whether a channel is active; the outbox says whether Domits still
// has changes waiting for the listing. Domits' own channel row (written only when a host switches a
// channel off, D5) wins while that disconnect runs or after it failed.
//
//   row DISCONNECTING ─▶ DISCONNECTING     (Channex still says active until the worker takes the listing off)
//   row ERROR         ─▶ NEEDS_ATTENTION   (the disconnect kept failing)
//   otherwise, Channex: unknown ─▶ UNKNOWN, inactive ─▶ DISCONNECTED, active ─▶ SYNCING or LIVE
export const CHANNEL_LABEL = Object.freeze({
  LIVE: "LIVE",
  SYNCING: "SYNCING",
  DISCONNECTING: "DISCONNECTING",
  DISCONNECTED: "DISCONNECTED",
  NEEDS_ATTENTION: "NEEDS_ATTENTION",
  UNKNOWN: "UNKNOWN",
});

export const channelDisplayLabel = ({ rowStatus, isActive, pendingOutbox } = {}) => {
  if (rowStatus === "DISCONNECTING") return CHANNEL_LABEL.DISCONNECTING;
  if (rowStatus === "ERROR") return CHANNEL_LABEL.NEEDS_ATTENTION;
  // Never guess "Live": when Channex did not say, the host must not think the OTA sells.
  if (typeof isActive !== "boolean") return CHANNEL_LABEL.UNKNOWN;
  if (!isActive) return CHANNEL_LABEL.DISCONNECTED;
  return pendingOutbox ? CHANNEL_LABEL.SYNCING : CHANNEL_LABEL.LIVE;
};
