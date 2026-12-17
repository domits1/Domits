import { CHANNEX_ARI_OUTBOX_STATUS as STATUS } from "./channexAriOutboxConstants.js";

// The Sync status card of one listing (#4294; design: channex_sync_status_card_design.md). Pure rules: the
// service reads the rows, this decides what the host sees.
//
//   any problem ──────────▶ NEEDS_ATTENTION
//   else changes waiting ─▶ SENDING
//   else ─────────────────▶ IN_SYNC

export const SYNC_STATE = Object.freeze({
  IN_SYNC: "IN_SYNC",
  SENDING: "SENDING",
  NEEDS_ATTENTION: "NEEDS_ATTENTION",
});

// NOT_ACCEPTED: the platforms refused a value the host can change. NOT_SENT: a Domits-side problem the
// alarm already reports to the team, so the host has nothing to fix.
export const PROBLEM_KIND = Object.freeze({ NOT_ACCEPTED: "NOT_ACCEPTED", NOT_SENT: "NOT_SENT" });

export const CHECK = Object.freeze({
  DONE: "DONE",
  SENDING: "SENDING",
  FAILED: "FAILED",
  REFUSED: "REFUSED",
  ADD_YOURSELF: "ADD_YOURSELF",
});

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PROBLEMS = 5;
// Kept on the channel row when the existing bookings could not be imported (channexDistributionListingsService).
const IMPORT_REFUSED = "CHANNEX_IMPORT_REFUSED";
// Platforms whose existing bookings Channex cannot copy into Domits, so the host adds them (#4322).
const PLATFORMS_WITHOUT_BOOKING_IMPORT = new Set(["Vrbo", "Agoda", "HopperHomes"]);
const CONNECTED_LABELS = new Set(["LIVE", "SYNCING"]);
const NOT_SENT_REASONS = new Set([
  "MAX_ATTEMPTS_EXCEEDED",
  "CHANNEX_UNAUTHORIZED",
  "CHANNEX_NOTHING_SENT",
  "CHANNEX_SYNC_FAILED",
]);

const problemKindOf = (failureReason) => {
  const reason = String(failureReason ?? "");
  if (reason.startsWith("CHANNEX_WARNING")) return PROBLEM_KIND.NOT_ACCEPTED;
  return NOT_SENT_REASONS.has(reason) ? PROBLEM_KIND.NOT_SENT : PROBLEM_KIND.NOT_ACCEPTED;
};

// A later send of the same change type over the same dates replaced the failed values.
const isCoveredBy = (failure) => (sent) =>
  sent.status === STATUS.PROCESSED &&
  sent.updatedAt > failure.updatedAt &&
  sent.dateFrom <= failure.dateFrom &&
  sent.dateTo >= failure.dateTo &&
  sent.changeTypes.some((type) => failure.changeTypes.includes(type));

// A change goes to every platform that is on, so Domits only knows who refused it when one platform was on.
const blamedOtaCode = (failure, connectedOtaCodes, channelRows) => {
  if (connectedOtaCodes.length !== 1) return null;
  const [otaCode] = connectedOtaCodes;
  const channelRow = channelRows.find((candidate) => candidate.otaCode === otaCode);
  return channelRow && channelRow.createdAt < failure.updatedAt ? otaCode : null;
};

const problemsOf = ({ recentRows, connectedOtaCodes, channelRows, now }) => {
  const failures = recentRows.filter((row) => row.status === STATUS.FAILED && row.updatedAt >= now - WINDOW_MS);
  return failures
    .filter((failure) => !recentRows.some(isCoveredBy(failure)))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((failure) => ({
      changeTypes: [...failure.changeTypes],
      dateFrom: failure.dateFrom,
      dateTo: failure.dateTo,
      kind: problemKindOf(failure.failureReason),
      at: failure.updatedAt,
      otaCode: blamedOtaCode(failure, connectedOtaCodes, channelRows),
    }));
};

const CHECK_SEVERITY = [CHECK.DONE, CHECK.SENDING, CHECK.FAILED];

// The turn-on full sync of one change type. A missing row was cleaned up after 30 days; turn-on queues
// these rows in the same transaction that makes the listing READY, so a missing one was sent.
const fullSyncCheck = (fullSyncRows, changeType) => {
  const newest = fullSyncRows
    .filter((row) => row.changeTypes.includes(changeType))
    .reduce((found, row) => (!found || row.updatedAt > found.updatedAt ? row : found), null);
  if (!newest || newest.status === STATUS.PROCESSED) return CHECK.DONE;
  if (newest.status === STATUS.FAILED) return CHECK.FAILED;
  return CHECK.SENDING;
};

const worseCheck = (a, b) => (CHECK_SEVERITY.indexOf(a) >= CHECK_SEVERITY.indexOf(b) ? a : b);

const bookingsImportedOf = (channelRow) => {
  if (PLATFORMS_WITHOUT_BOOKING_IMPORT.has(channelRow.otaCode)) return CHECK.ADD_YOURSELF;
  return channelRow.lastErrorCode === IMPORT_REFUSED ? CHECK.REFUSED : CHECK.DONE;
};

const postConnectOf = ({ channelRows, fullSyncRows, now }) => {
  const pricesSent = worseCheck(fullSyncCheck(fullSyncRows, "rates"), fullSyncCheck(fullSyncRows, "restrictions"));
  const availabilitySent = fullSyncCheck(fullSyncRows, "availability");
  return channelRows
    .filter((channelRow) => channelRow.status === "ACTIVE" && channelRow.createdAt >= now - WINDOW_MS)
    .map((channelRow) => ({
      otaCode: channelRow.otaCode,
      connectedAt: channelRow.createdAt,
      pricesSent,
      availabilitySent,
      bookingsImported: bookingsImportedOf(channelRow),
    }));
};

const platformsOf = (connectedOtaCodes, bookingActivity) =>
  connectedOtaCodes.map((otaCode) => ({
    otaCode,
    upcomingBookingCount: bookingActivity[otaCode]?.upcomingCount ?? 0,
    lastReceivedAt: bookingActivity[otaCode]?.lastReceivedAt ?? null,
  }));

const stateOf = (problemCount, waitingCount) => {
  if (problemCount > 0) return SYNC_STATE.NEEDS_ATTENTION;
  return waitingCount > 0 ? SYNC_STATE.SENDING : SYNC_STATE.IN_SYNC;
};

export const buildSyncStatus = ({ summary, recentRows, fullSyncRows, bookingActivity, channels, channelRows, now }) => {
  const connectedOtaCodes = channels
    .filter((channel) => CONNECTED_LABELS.has(channel.label))
    .map((channel) => channel.otaCode);
  const problems = problemsOf({ recentRows, connectedOtaCodes, channelRows, now });
  return {
    state: stateOf(problems.length, summary.waitingCount),
    lastSentAt: summary.lastSentAt,
    waitingCount: summary.waitingCount,
    upcomingBookingCount: Object.values(bookingActivity).reduce((sum, activity) => sum + activity.upcomingCount, 0),
    platforms: platformsOf(connectedOtaCodes, bookingActivity),
    problems: problems.slice(0, MAX_PROBLEMS),
    problemCount: problems.length,
    postConnect: postConnectOf({ channelRows, fullSyncRows, now }),
  };
};
