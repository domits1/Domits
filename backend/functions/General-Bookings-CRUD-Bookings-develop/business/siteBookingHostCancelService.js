import { assertBookingNotClosed } from "./bookingService.js";
import { BadRequestException } from "../util/exception/badRequestException.js";
import ConflictException from "../util/exception/ConflictException.js";
import Forbidden from "../util/exception/Forbidden.js";
import NotFoundException from "../util/exception/NotFoundException.js";
import { STANDALONE_SITE_BOOKING_SOURCE, isSiteCheckoutSessionId } from "../util/siteCheckout.js";
import { bookingAvailabilityChange } from "../.shared/channelManagement/utils/channexBookingChange.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";

const PAID = "Paid";
const AWAITING_PAYMENT = "Awaiting Payment";
const INQUIRY = "Inquiry";
const CANCELLED_STATUSES = new Set(["Cancelled", "Canceled"]);
const REFUNDED = "refunded";

export const GUEST_JUST_PAID_MESSAGE =
  "The guest has just paid. Reload the page; you can then cancel the paid booking and the guest gets a full refund.";
const ALREADY_CANCELLED_MESSAGE = "This booking is already cancelled.";

const stripeUnavailable = () =>
  Object.assign(
    new Error("Stripe could not close the payment link, so nothing changed. Please try again in a moment."),
    {
      statusCode: 502,
    }
  );

export default class SiteBookingHostCancelService {
  constructor({
    authManager,
    reservationRepository,
    siteCheckoutRepository,
    notifier,
    priceLabsBookingNotifier,
    refund,
  }) {
    this.authManager = authManager;
    this.reservationRepository = reservationRepository;
    this.siteCheckoutRepository = siteCheckoutRepository;
    this.notifier = notifier;
    this.priceLabsBookingNotifier = priceLabsBookingNotifier;
    this.refund = refund;
  }

  async cancel(bookingId, authToken) {
    const user = await this.authManager.authenticateUser(authToken);
    const booking = await this.readBooking(bookingId);
    if (booking.hostid !== user.sub) throw new Forbidden("Only the host of this booking may cancel it.");
    if (booking.booking_source !== STANDALONE_SITE_BOOKING_SOURCE) {
      throw new BadRequestException("Only a booking from your website can be cancelled here.");
    }
    assertBookingNotClosed(booking);
    if (booking.status === PAID) return this.cancelPaid(booking);
    if (booking.status === AWAITING_PAYMENT) return this.cancelUnpaid(booking);
    if (booking.status === INQUIRY) throw new BadRequestException("This is still a request. Decline it instead.");
    if (CANCELLED_STATUSES.has(booking.status)) throw new ConflictException(ALREADY_CANCELLED_MESSAGE);
    throw new ConflictException("This booking is no longer open, so there is nothing to cancel.");
  }

  async readBooking(bookingId) {
    const booking = (await this.reservationRepository.getBookingById(bookingId))?.response;
    if (!booking) throw new NotFoundException("Booking not found.");
    return booking;
  }

  async cancelPaid(booking) {
    const amountCents = Number(booking.total_price_minor);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      throw new ConflictException("This booking has no stored amount to refund. Contact Domits support to cancel it.");
    }
    await this.markCancelled(booking, amountCents);
    const refund = await this.refundInFull(booking, amountCents);
    await this.saveRefund(booking.id, refund);
    const refundedInFull = refund.refundStatus === REFUNDED && refund.refundedAmount === amountCents;
    const refundStatus = refund.refundStatus === REFUNDED && !refundedInFull ? "unknown" : refund.refundStatus;
    await this.tellGuestAndChannels(booking, { paid: true, refunded: refundedInFull });
    return { bookingId: booking.id, status: "Cancelled", refund: { status: refundStatus, amountCents } };
  }

  async cancelUnpaid(booking) {
    if (!isSiteCheckoutSessionId(booking.paymentid)) {
      throw new ConflictException(
        "This booking waits for a payment that is not a website payment link. Contact Domits support to cancel it."
      );
    }
    await this.closePaymentLink(booking.paymentid);
    await this.markCancelled(booking, null);
    await this.tellGuestAndChannels(booking, { paid: false, refunded: false });
    return { bookingId: booking.id, status: "Cancelled", refund: null };
  }

  async closePaymentLink(sessionId) {
    try {
      await this.siteCheckoutRepository.expireSession(sessionId);
    } catch (error) {
      const session = await this.siteCheckoutRepository.retrieveSession(sessionId).catch(() => null);
      if (session?.status === "expired") return;
      if (session?.status === "complete") throw new ConflictException(GUEST_JUST_PAID_MESSAGE);
      console.error("Website booking: the payment link could not be closed.", { sessionId, message: error?.message });
      throw stripeUnavailable();
    }
  }

  async markCancelled(booking, refundOwedCents) {
    const channexChange = bookingAvailabilityChange(booking.property_id, ARI_CHANGE_SOURCE.BOOKING, {
      arrivalMs: Number(booking.arrivaldate),
      departureMs: Number(booking.departuredate),
    });
    const cancelled = await this.reservationRepository.cancelSiteBookingByHost({
      booking,
      channexChange,
      refundOwedCents,
    });
    if (!cancelled) throw await this.changedMeanwhile(booking.id);
  }

  async changedMeanwhile(bookingId) {
    const current = await this.readBooking(bookingId);
    if (current.status === PAID) return new ConflictException(GUEST_JUST_PAID_MESSAGE);
    if (CANCELLED_STATUSES.has(current.status)) return new ConflictException(ALREADY_CANCELLED_MESSAGE);
    return new ConflictException("This booking changed in the meantime. Reload the page and try again.");
  }

  async refundInFull(booking, amountCents) {
    try {
      return await this.refund(booking, amountCents);
    } catch (error) {
      return {
        requestedAmount: amountCents,
        stripeRefundId: null,
        refundError: error.message,
        refundStatus: "unknown",
      };
    }
  }

  async saveRefund(bookingId, refund) {
    try {
      await this.reservationRepository.recordGuestRefund(bookingId, refund);
    } catch (error) {
      console.error("Website booking: the refund of a host cancellation could not be saved.", {
        bookingId,
        stripeRefundId: refund.stripeRefundId,
        message: error?.message,
      });
    }
  }

  async tellGuestAndChannels(booking, outcome) {
    try {
      await this.notifier.cancelledByHost(booking, outcome);
    } catch (error) {
      console.error("Website booking: the cancellation email could not be sent.", { bookingId: booking.id });
    }
    await this.priceLabsBookingNotifier.notifyBookingChange(booking.hostid, "booking_cancelled");
  }
}
