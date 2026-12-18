export const CANCEL_WEBSITE_BOOKING = "cancel-website-booking";
export const NO_ANSWER_AFTER_MS = 35000;

const CANCELLED = "Cancelled";
const SIGNED_OUT_STATUS = 401;
const NOTHING_CHANGED_STATUS = 500;
const REFUSAL_STATUSES = new Set([400, 403, 404, 409]);
const REFUNDED = "refunded";
const UNKNOWN = "unknown";
const STORED_REFUND_STATUSES = new Set([REFUNDED, "not_refunded", UNKNOWN]);

export const waitForCancelAnswer = (request, waitMs = NO_ANSWER_AFTER_MS) => {
  let timer;
  const noAnswer = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("The cancel request got no answer in time.")), waitMs);
  });
  return Promise.race([request, noAnswer]).finally(() => clearTimeout(timer));
};

export const isConfirmedCancel = (result) => result?.status === CANCELLED;

export const describeCancelFailure = (error, t) => {
  if (error?.status === SIGNED_OUT_STATUS) return t.signedOut;
  if (REFUSAL_STATUSES.has(error?.status)) return error.response?.message || t.failed;
  if (error?.status === NOTHING_CHANGED_STATUS) return t.failed;
  return t.unconfirmed;
};

export const refundStatusAfterCancel = (result) => {
  if (result.refund === null) return null;
  const status = result.refund?.status;
  return STORED_REFUND_STATUSES.has(status) ? status : UNKNOWN;
};

const amountFromCents = (cents, fallbackAmount) => {
  const value = Number(cents);
  return Number.isSafeInteger(value) && value > 0 ? value / 100 : fallbackAmount;
};

export const websiteRefundAmount = (booking, pageTotal) => amountFromCents(booking?.total_price_minor, pageTotal);

export const describeCancelOutcome = (result, { formatAmount, fallbackAmount }, t) => {
  if (result.refund === null) return { isWarning: false, text: t.cancelledUnpaid };
  const amount = formatAmount(amountFromCents(result.refund?.amountCents, fallbackAmount));
  if (result.refund?.status === REFUNDED) {
    return { isWarning: false, text: t.cancelledPaid.replace("{amount}", amount) };
  }
  return { isWarning: true, text: t.refundPending.replace("{amount}", amount) };
};
