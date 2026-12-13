const PAID_STATUS = "Paid";
const RETRY_STATUS = "RETRY";

export const HOST_SCREENING_STATUS = Object.freeze({
  PASSED: "PASSED",
  FLAGGED: "FLAGGED",
  FAILED: "FAILED",
  PENDING: "PENDING",
  UNAVAILABLE: "UNAVAILABLE",
  NOT_SCREENED: "NOT_SCREENED",
});

const STATUS_FOR_HOST = new Map([
  ["PASSED", HOST_SCREENING_STATUS.PASSED],
  ["FLAGGED", HOST_SCREENING_STATUS.FLAGGED],
  ["FAILED", HOST_SCREENING_STATUS.FAILED],
  ["ERROR", HOST_SCREENING_STATUS.UNAVAILABLE],
  ["SKIPPED", HOST_SCREENING_STATUS.NOT_SCREENED],
]);

const STATUSES_WITH_REASON = new Set([HOST_SCREENING_STATUS.FLAGGED, HOST_SCREENING_STATUS.FAILED]);

const unfinishedStatus = ({ booking, wasTried, now }) => {
  if (booking.status !== PAID_STATUS) {
    return null;
  }
  if (Number(booking.arrivaldate) > now) {
    return HOST_SCREENING_STATUS.PENDING;
  }
  return wasTried ? HOST_SCREENING_STATUS.UNAVAILABLE : null;
};

export const toHostScreening = ({ booking, assessment, now }) => {
  const isUnfinished = !assessment || assessment.status === RETRY_STATUS;
  const status = isUnfinished
    ? unfinishedStatus({ booking, wasTried: Boolean(assessment), now })
    : STATUS_FOR_HOST.get(assessment.status);

  if (!status) {
    return null;
  }
  return { status, reason: STATUSES_WITH_REASON.has(status) ? (assessment.flaggedReason ?? null) : null };
};
