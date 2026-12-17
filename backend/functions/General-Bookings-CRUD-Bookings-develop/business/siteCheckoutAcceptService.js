import { randomUUID } from "node:crypto";
import ConflictException from "../util/exception/ConflictException.js";
import { BadRequestException } from "../util/exception/badRequestException.js";
import { CONFLICT_EXISTING_BOOKING, STAY_CHANGED } from "../data/reservationRepository.js";

const SESSION_LIFETIME_SECONDS = 23 * 60 * 60;
const AWAITING_PAYMENT = "Awaiting Payment";
const EURO = "eur";
const PAYMENT_METHOD_TYPES = Object.freeze(["card", "ideal"]);
const CARD_ONLY = Object.freeze(["card"]);
const isPaymentMethodRefusal = (error) =>
  error?.type === "StripeInvalidRequestError" && error?.param === "payment_method_types";
const currencyOf = (booking) =>
  String(booking.currency ?? "")
    .trim()
    .toLowerCase() || EURO;
const isoDate = (ms) => new Date(Number(ms)).toISOString().slice(0, 10);

export const HOST_PAYOUTS_NOT_READY_MESSAGE =
  "Connect your Stripe account under Finance and finish the payout setup before you accept, so the guest's payment can reach you.";
export const REQUEST_NOT_IN_EUROS_MESSAGE =
  "Website payments only work in euros, and this request is in another currency. Decline it and ask the guest to send a new request.";
export const REQUEST_WITHOUT_COMMISSIONABLE_AMOUNT_MESSAGE =
  "This request was sent before website payments started. Decline it and ask the guest to send a new request.";

const acceptNotSaved = () =>
  Object.assign(new Error("The accept is not confirmed; nothing was charged. Reload the request to see its status."), {
    statusCode: 500,
  });

const REFUSAL_MESSAGES = {
  [CONFLICT_EXISTING_BOOKING]: "Dates are no longer available for this booking.",
  [STAY_CHANGED]: "The dates of this request changed while you accepted it. Open the request again and accept.",
};

const stripeUnavailable = () =>
  Object.assign(new Error("We could not prepare the payment with Stripe. Please try again in a moment."), {
    statusCode: 502,
  });

export default class SiteCheckoutAcceptService {
  constructor({
    reservationRepository,
    siteCheckoutRepository,
    commissionService,
    notifier,
    propertyRepository,
    externalCalendarService,
    clock = Date.now,
  }) {
    this.reservationRepository = reservationRepository;
    this.propertyRepository = propertyRepository;
    this.externalCalendarService = externalCalendarService;
    this.siteCheckoutRepository = siteCheckoutRepository;
    this.commissionService = commissionService;
    this.notifier = notifier;
    this.clock = clock;
  }

  async accept(booking) {
    if (
      booking.commissionable_accommodation_cents === null ||
      booking.commissionable_accommodation_cents === undefined
    ) {
      throw new ConflictException(REQUEST_WITHOUT_COMMISSIONABLE_AMOUNT_MESSAGE);
    }
    const totalCents = Number(booking.total_price_minor);
    if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
      throw new ConflictException(REQUEST_WITHOUT_COMMISSIONABLE_AMOUNT_MESSAGE);
    }
    if (currencyOf(booking) !== EURO) {
      throw new ConflictException(REQUEST_NOT_IN_EUROS_MESSAGE);
    }
    const accountId = await this.payoutReadyAccount(booking.hostid);
    await this.propertyRepository.assertBookingDatesAvailable({
      propertyId: booking.property_id,
      arrivalDateMs: booking.arrivaldate,
      departureDateMs: booking.departuredate,
    });
    await this.externalCalendarService.ensureNoExternalConflict({
      propertyId: booking.property_id,
      arrivalMs: booking.arrivaldate,
      departureMs: booking.departuredate,
    });
    const siteUrl = await this.siteCheckoutRepository.findSiteUrl(booking.site_id);
    if (!siteUrl) {
      throw new ConflictException(
        "Your website has no published address yet. Publish it before you accept its requests."
      );
    }
    const commission = await this.commissionService.forHost(booking.hostid, booking.commissionable_accommodation_cents);
    const expiresAt = Math.floor(this.clock() / 60000) * 60 + SESSION_LIFETIME_SECONDS;
    const session = await this.createSession(booking, { accountId, siteUrl, commission, totalCents, expiresAt });

    let result;
    try {
      result = await this.reservationRepository.acceptInquiryWithOverlapDecline({
        bookingId: booking.id,
        propertyId: booking.property_id,
        arrivalDateMs: booking.arrivaldate,
        departureDateMs: booking.departuredate,
        refuseChangedStay: true,
        acceptedValues: {
          paymentid: session.id,
          commission_rate: commission.rate,
          commission_amount_cents: String(commission.amountCents),
        },
      });
    } catch (error) {
      const stored = await this.releaseSession(booking.id, session.id);
      if (!stored) {
        console.error("Website checkout: the accept could not be saved.", {
          bookingId: booking.id,
          message: error?.message,
        });
        throw acceptNotSaved();
      }
      result = { accepted: true, declinedCount: 0 };
    }
    if (!result.accepted) {
      await this.releaseSession(booking.id, session.id);
      throw new BadRequestException(REFUSAL_MESSAGES[result.reason] ?? "Booking is not in Inquiry status.");
    }

    const paymentLink = { url: session.url, expiresAt: new Date(expiresAt * 1000).toISOString() };
    return {
      bookingId: booking.id,
      status: AWAITING_PAYMENT,
      declinedCount: result.declinedCount,
      paymentLink: { ...paymentLink, emailed: await this.emailLink(booking, paymentLink) },
      commission: { rate: commission.rate, amountCents: commission.amountCents },
    };
  }

  async payoutReadyAccount(hostId) {
    const accountId = await this.siteCheckoutRepository.findConnectedAccountId(hostId);
    if (!accountId) throw new ConflictException(HOST_PAYOUTS_NOT_READY_MESSAGE);
    let account;
    try {
      account = await this.siteCheckoutRepository.retrieveAccount(accountId);
    } catch (error) {
      console.error("Website checkout: the host's Stripe account could not be read.", {
        hostId,
        message: error?.message,
      });
      throw stripeUnavailable();
    }
    const canReceivePayouts =
      account?.charges_enabled === true &&
      account?.payouts_enabled === true &&
      account?.capabilities?.transfers === "active";
    if (!canReceivePayouts) {
      throw new ConflictException(HOST_PAYOUTS_NOT_READY_MESSAGE);
    }
    return accountId;
  }

  async createSession(booking, { accountId, siteUrl, commission, totalCents, expiresAt }) {
    const propertyName = await this.notifier.propertyName(booking);
    const metadata = { bookingId: booking.id, publicBookingRef: booking.public_booking_ref };
    const sessionWith = (paymentMethodTypes) =>
      this.siteCheckoutRepository.createSession(
        {
          mode: "payment",
          payment_method_types: [...paymentMethodTypes],
          customer_email: booking.guest_email,
          client_reference_id: booking.public_booking_ref,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: EURO,
                unit_amount: totalCents,
                product_data: {
                  name: `${propertyName}, ${isoDate(booking.arrivaldate)} to ${isoDate(booking.departuredate)}`,
                },
              },
            },
          ],
          payment_intent_data: {
            application_fee_amount: commission.amountCents,
            transfer_data: { destination: accountId },
            receipt_email: booking.guest_email,
            metadata,
          },
          metadata,
          expires_at: expiresAt,
          success_url: siteUrl,
          cancel_url: siteUrl,
        },
        { idempotencyKey: `site-checkout-${booking.id}-${randomUUID()}` }
      );
    try {
      return await sessionWith(PAYMENT_METHOD_TYPES).catch((error) => {
        if (!isPaymentMethodRefusal(error)) throw error;
        console.error("Website checkout: Stripe refused iDEAL, so this payment link offers card only.", {
          bookingId: booking.id,
          message: error?.message,
        });
        return sessionWith(CARD_ONLY);
      });
    } catch (error) {
      console.error("Website checkout: the Stripe session could not be created.", {
        bookingId: booking.id,
        message: error?.message,
      });
      throw stripeUnavailable();
    }
  }

  async releaseSession(bookingId, sessionId) {
    try {
      const current = await this.reservationRepository.getBookingById(bookingId);
      if (current?.response?.paymentid === sessionId) return true;
      await this.siteCheckoutRepository.expireSession(sessionId);
    } catch (error) {
      console.error("Website checkout: an unused Stripe session could not be expired.", {
        bookingId,
        sessionId,
        message: error?.message,
      });
    }
    return false;
  }

  async emailLink(booking, paymentLink) {
    try {
      await this.notifier.paymentLink(booking, paymentLink);
      return true;
    } catch (error) {
      console.error("Website checkout: the payment link email could not be sent.", {
        bookingId: booking.id,
        message: error?.message,
      });
      return false;
    }
  }
}
