import { describeSyncOutcome } from "./syncOutcome";

const SYNC_KIND_LABELS = new Map([
  ["ari", "Prices, availability and rules"],
  ["availability", "Availability"],
  ["booking-availability", "Availability"],
  ["restrictions", "Prices and stay rules"],
  ["calendar-change", "Calendar update"],
  ["certification_full", "Full sync"],
  ["booking_pull", "Bookings import"],
  ["booking_poll", "Bookings check"],
  ["booking_receive", "Booking received"],
  ["booking_ack", "Booking confirmed"],
]);
const FALLBACK_KIND_LABEL = "Sync";

const countOf = (list) => (Array.isArray(list) ? list.length : 0);

const toOutcomeInput = (item) => ({
  status: item.status,
  overallSuccess: item.overallSuccess === true,
  startedAt: item.startedAt,
  finishedAt: item.finishedAt,
  warningCount: countOf(item.warnings),
  errorCount: countOf(item.errors),
});

export function toSyncHistoryRow(item) {
  const outcomeInput = toOutcomeInput(item);
  const outcome = describeSyncOutcome(outcomeInput);

  return {
    id: item.id,
    startedAt: item.startedAt,
    kind: SYNC_KIND_LABELS.get(item.syncType) ?? FALLBACK_KIND_LABEL,
    tone: outcome.tone,
    outcomeLabel: outcome.label,
    warningCount: outcomeInput.warningCount,
    errorCount: outcomeInput.errorCount,
  };
}

export function toSyncHistory(response) {
  if (!Array.isArray(response?.items)) {
    throw new TypeError("The sync evidence answer has no items list.");
  }
  const items = response.items.filter(Boolean);
  return { rows: items.map(toSyncHistoryRow), latest: items.length ? toOutcomeInput(items[0]) : null };
}
