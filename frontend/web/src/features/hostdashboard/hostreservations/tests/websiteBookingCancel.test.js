import { describeCancelOutcome, refundStatusAfterCancel } from "../utils/websiteBookingCancel.js";
import { formatBookingAmount } from "../../utils/bookingCurrency.js";
import hostReservationDetailsTranslations from "../../translations/hostReservationDetailsTranslations.js";

const t = hostReservationDetailsTranslations.en.websiteCancel;
const amounts = { formatAmount: (amount) => formatBookingAmount({}, amount), fallbackAmount: 2450 };
const cancelled = (refund) => ({ bookingId: "booking-1", status: "Cancelled", refund });
const NOT_CONFIRMED =
  "The refund of €2,400.00 is not confirmed yet, so Domits support arranges it with the guest. You do not need to do anything.";

describe("the outcome a host sees after cancelling a website booking", () => {
  test.each([
    [
      "a full refund",
      cancelled({ status: "refunded", amountCents: 240000 }),
      { isWarning: false, text: "The guest gets a full refund of €2,400.00." },
      "refunded",
    ],
    [
      "a refund Stripe did not confirm",
      cancelled({ status: "unknown", amountCents: 240000 }),
      { isWarning: true, text: NOT_CONFIRMED },
      "unknown",
    ],
    [
      "a refund Stripe refused",
      cancelled({ status: "not_refunded", amountCents: 240000 }),
      { isWarning: true, text: NOT_CONFIRMED },
      "not_refunded",
    ],
    [
      "a refund status the page does not know",
      cancelled({ status: "pending", amountCents: 240000 }),
      { isWarning: true, text: NOT_CONFIRMED },
      "unknown",
    ],
    [
      "a booking that was never paid",
      cancelled(null),
      { isWarning: false, text: "Nothing was charged, and the guest's payment link no longer works." },
      null,
    ],
  ])("after %s", (_case, result, outcome, refundStatus) => {
    expect(describeCancelOutcome(result, amounts, t)).toEqual(outcome);
    expect(refundStatusAfterCancel(result)).toBe(refundStatus);
  });

  test("names the amount from the page when the answer carries none", () => {
    expect(describeCancelOutcome(cancelled({ status: "refunded" }), amounts, t).text).toBe(
      "The guest gets a full refund of €2,450.00."
    );
  });
});
