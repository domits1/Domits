export const CANCEL_WEBSITE_BOOKING = "cancel-website-booking";
export const NO_ANSWER_AFTER_MS = 35000;

const CANCELLED = "Cancelled";
const SIGNED_OUT_STATUS = 401;
const NOTHING_CHANGED_STATUS = 500;
const REFUSAL_STATUSES = new Set([400, 403, 404, 409]);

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
