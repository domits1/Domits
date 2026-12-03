import { parseDecimalToMinorUnits } from "database/money";
import { Booking } from "database/models/Booking";
import { updateBookingMinorUnits } from "./backfillCli.js";

export function resolveSourceCurrency(booking) {
  const bookingType = String(booking.bookingtype || "").trim().toLowerCase();
  if (bookingType === "channex") {
    const storedCurrency = String(booking.currency || "").trim().toUpperCase();
    return storedCurrency || null;
  }
  if (bookingType === "inquiry" && booking.booking_source === "STANDALONE_SITE") {
    return String(booking.currency || "EUR").trim().toUpperCase() || null;
  }
  return null;
}

export async function backfillStoredBookingAmount(booking, client, commit, logger = console) {
  const currency = resolveSourceCurrency(booking);
  if (!currency) {
    const bookingType = String(booking.bookingtype || "").trim().toLowerCase();
    const reason = bookingType === "channex"
      ? "Channex booking has no stored currency; the amount cannot be interpreted safely."
      : "source or currency cannot be established safely.";
    logger.info(`Skipping booking ${booking.id}: ${reason}`);
    return "skipped";
  }

  let amountMinor;
  try {
    amountMinor = parseDecimalToMinorUnits(String(booking.total_price), currency);
    if (BigInt(amountMinor) < 0n) throw new RangeError("Booking totals cannot be negative.");
  } catch (error) {
    logger.error(`Skipping booking ${booking.id}: ${error.message}`);
    return "skipped";
  }

  logger.info(`Booking ${booking.id}: ${booking.total_price} ${currency} -> total_price_minor=${amountMinor}`);
  if (!commit) return "wouldUpdate";

  return updateBookingMinorUnits(client, booking, { total_price_minor: amountMinor });
}

export async function backfillDirectBookingFromPaymentIntent(booking, stripe, client, commit, logger = console) {
  const paymentId = String(booking.paymentid || "").trim();
  const bookingType = String(booking.bookingtype || "").trim().toLowerCase();
  const currency = String(booking.currency || "EUR").trim().toUpperCase();

  if (bookingType !== "direct" || !/^pi_\\w+$/.test(paymentId) || currency !== "EUR") {
    return "skipped";
  }

  let paymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.retrieve(paymentId);
  } catch (error) {
    logger.error(`Stripe retrieval failed for booking ${booking.id} payment ${paymentId}:`, error.message || error);
    return "error";
  }

  if (paymentIntent?.currency?.toLowerCase() !== "eur") {
    logger.warn(`Skipping booking ${booking.id}: PaymentIntent currency is not EUR.`);
    return "skipped";
  }
  if (paymentIntent?.status !== "succeeded") {
    logger.info(`Skipping booking ${booking.id}: PaymentIntent status is ${paymentIntent?.status || "unknown"}.`);
    return "skipped";
  }
  if (
    !Number.isSafeInteger(paymentIntent.amount) ||
    paymentIntent.amount < 0 ||
    !Number.isSafeInteger(paymentIntent.amount_received) ||
    paymentIntent.amount_received !== paymentIntent.amount
  ) {
    logger.warn(`Skipping booking ${booking.id}: PaymentIntent amount and amount_received are not the same safe integer value.`);
    return "skipped";
  }

  const amountMinor = paymentIntent.amount;
  const amountMajor = amountMinor / 100;
  let legacyAmountMinor = null;
  if (booking.total_price !== null && booking.total_price !== undefined) {
    try {
      legacyAmountMinor = Number(parseDecimalToMinorUnits(String(booking.total_price), "EUR"));
    } catch (error) {
      logger.warn(`Skipping booking ${booking.id}: stored total_price is invalid (${error.message}).`);
      return "skipped";
    }
  }

  if (legacyAmountMinor !== null && legacyAmountMinor !== 0 && legacyAmountMinor !== amountMinor) {
    logger.warn(
      `Skipping booking ${booking.id}: stored total_price (${legacyAmountMinor}) does not match the Stripe PaymentIntent amount (${amountMinor}).`
    );
    return "skipped";
  }

  logger.info(
    `Booking ${booking.id}: payment=${paymentId} PaymentIntent amount=${amountMinor} EUR cents -> total_price_minor=${amountMinor}`
  );

  if (!commit) return "wouldUpdate";

  return updateBookingMinorUnits(client, booking, {
    total_price_minor: String(amountMinor),
    ...(booking.total_price === null || booking.total_price === undefined || Number(booking.total_price) === 0
      ? { total_price: amountMajor }
      : {}),
  }, paymentId);
}

const stripeObjectId = (value) => {
  if (typeof value === "string") return value.trim();
  if (value && typeof value.id === "string") return value.id.trim();
  return "";
};

const statusForStripe = (status) => {
  switch (String(status || "").toLowerCase()) {
    case "succeeded":
      return "refunded";
    case "failed":
    case "canceled":
      return "not_refunded";
    default:
      return null;
  }
};

export async function reconcileBookingRefund(booking, stripe, client, commit, logger = console) {
  const refundId = String(booking.stripe_refund_id || "").trim();
  const paymentId = String(booking.paymentid || "").trim();
  const expectedCurrency = String(booking.currency || "").trim().toLowerCase();

  if (!/^re_\\w+$/.test(refundId) || !paymentId || !expectedCurrency) {
    logger.info(`Skipping booking ${booking.id}: refund ID, payment ID or booking currency is missing.`);
    return "skipped";
  }

  let refund;
  try {
    refund = await stripe.refunds.retrieve(refundId);
  } catch (error) {
    logger.error(`Could not retrieve Stripe refund ${refundId} for booking ${booking.id}:`, error.message || error);
    return "error";
  }

  if (stripeObjectId(refund?.id) !== refundId) {
    logger.warn(`Skipping booking ${booking.id}: retrieved refund ID does not match the stored Stripe refund ID.`);
    return "skipped";
  }

  if (stripeObjectId(refund?.payment_intent) !== paymentId) {
    logger.warn(`Skipping booking ${booking.id}: refund PaymentIntent does not match the booking payment ID.`);
    return "skipped";
  }

  if (String(refund?.currency || "").toLowerCase() !== expectedCurrency) {
    logger.warn(
      `Skipping booking ${booking.id}: refund currency ${refund?.currency || "unknown"} does not match booking currency ${expectedCurrency}.`
    );
    return "skipped";
  }

  const refundStatus = statusForStripe(refund.status);
  if (!refundStatus) {
    logger.info(
      `Skipping booking ${booking.id}: Stripe refund status is non-final (${refund?.status || "unknown"}); stored refund status left unchanged.`
    );
    return "skipped";
  }

  const changes = { refund_status: refundStatus };
  if (refundStatus === "refunded") {
    if (!Number.isSafeInteger(refund.amount) || refund.amount < 0) {
      logger.error(`Skipping booking ${booking.id}: Stripe returned an invalid refund amount.`);
      return "error";
    }
    changes.refunded_amount = refund.amount;
  } else {
    changes.refunded_amount = 0;
  }

  logger.info(
    `Booking ${booking.id}: Stripe refund ${refund.id} status=${refund.status}; actual amount=${changes.refunded_amount} ${expectedCurrency.toUpperCase()}`
  );
  if (!commit) return "wouldReconcile";

  try {
    const result = await client.createQueryBuilder().update(Booking).set(changes)
      .where("id = :id", { id: booking.id })
      .andWhere("stripe_refund_id = :refundId", { refundId })
      .andWhere("paymentid = :paymentId", { paymentId })
      .execute();
    return Number(result?.affected) > 0 ? "verified" : "skipped";
  } catch (error) {
    logger.error(`Failed to reconcile booking ${booking.id}:`, error.message || error);
    return "error";
  }
}
