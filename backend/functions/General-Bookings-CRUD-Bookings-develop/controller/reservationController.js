import BookingService, { assertBookingNotClosed } from "../business/bookingService.js";
import PaymentService from "../business/paymentService.js";
import { BadRequestException } from "../util/exception/badRequestException.js";
import SystemManagerRepository from "../data/systemManagerRepository.js";
import { calculateRefundAmountCents } from "../util/refundCalculator.js";
import Forbidden from "../util/exception/Forbidden.js";
import Unauthorized from "../util/exception/Unauthorized.js";
import NotFoundException from "../util/exception/NotFoundException.js";
import PublicSiteBookingRequestService from "../business/publicSiteBookingRequestService.js";
import { PublicBookingRequestError } from "../util/exception/PublicBookingRequestError.js";
import { randomUUID } from "node:crypto";
import { sendFinanceNotification } from "../business/financeNotificationService.js";
import SiteCheckoutReconcileService from "../business/siteCheckoutReconcileService.js";
import SiteCheckoutNotifier from "../business/siteCheckoutEmails.js";
import ReservationRepository from "../data/reservationRepository.js";
import SiteCheckoutRepository from "../data/siteCheckoutRepository.js";
import SiteBookingHostCancelService from "../business/siteBookingHostCancelService.js";
import { STANDALONE_SITE_BOOKING_SOURCE } from "../util/siteCheckout.js";

import responsejson from "../util/const/responseheader.json" with { type: "json" };
import { bookingAvailabilityChange } from "../.shared/channelManagement/utils/channexBookingChange.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";
const responseHeaderJSON = responsejson;
const REFUND_CURRENCY = "eur";
const STRIPE_REFUND_REASON = "requested_by_customer";
const HOST_TRANSFER_REVERSAL = Object.freeze({ reverse_transfer: true, refund_application_fee: true });
const REFUND_STATUS = Object.freeze({
  REFUNDED: "refunded",
  NOT_REFUNDED: "not_refunded",
  UNKNOWN: "unknown",
});
const isWebsiteBooking = (booking) => booking.booking_source === STANDALONE_SITE_BOOKING_SOURCE;
const isHostTransferOf = (paymentIntent, booking) =>
  Boolean(paymentIntent?.transfer_data?.destination) && paymentIntent?.metadata?.bookingId === booking.id;
const resolveRefundedAmount = (status, amount) => {
  if (status === REFUND_STATUS.REFUNDED) return amount;
  if (status === REFUND_STATUS.NOT_REFUNDED) return 0;
  return undefined;
};
const CHANNEX_ACTIVE_CANCELLATION_STATUSES = new Set(["awaiting payment", "paid"]);
const PUBLIC_SITE_BOOKINGS_PATH_PATTERN = /\/public\/sites\/([^/]+)\/bookings\/?$/;
const HOST_CANCEL_FAILED_MESSAGE = "The booking could not be cancelled. Nothing changed; please try again.";
const PUBLIC_BOOKING_INTERNAL_ERROR_MESSAGE = "Something went wrong while sending your booking request. Please try again.";

const readHeader = (headers, name) => {
  const wanted = name.toLowerCase();
  const match = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === wanted);
  return match ? match[1] : undefined;
};

const resolvePublicSiteId = (event) =>
  event?.pathParameters?.siteId || PUBLIC_SITE_BOOKINGS_PATH_PATTERN.exec(String(event?.path || ""))?.[1] || "";

const parsePublicBookingRequestBody = (rawBody) => {
  let parsed;
  try {
    parsed = JSON.parse(rawBody || "");
  } catch (error) {
    throw new PublicBookingRequestError("invalid_request", "The request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new PublicBookingRequestError("invalid_request", "The request body must be a JSON object.");
  }
  return parsed;
};

const buildPublicBookingErrorResponse = ({ statusCode, code, message, requestId }) => ({
  statusCode,
  headers: responseHeaderJSON,
  body: JSON.stringify({ error: { code, message, requestId } }),
});

const normalizeJsonNumber = (value) => {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) ? numeric : String(value);
};

const toJsonSafeResponse = (value) => {
  const seen = new WeakSet();

  return JSON.parse(
    JSON.stringify(value, (_key, nestedValue) => {
      if (typeof nestedValue === "bigint") {
        return normalizeJsonNumber(nestedValue);
      }

      if (nestedValue && typeof nestedValue === "object") {
        if (seen.has(nestedValue)) return undefined;
        seen.add(nestedValue);
      }

      return nestedValue;
    })
  );
};

const normalizeBookingStatus = (status) =>
  String(status || "")
    .trim()
    .toLowerCase();

const normalizeStoredRefundStatus = (status) => {
  const normalizedStatus = String(status || "").trim().toLowerCase();
  return Object.values(REFUND_STATUS).includes(normalizedStatus) ? normalizedStatus : null;
};

const resolveStripeRefundStatus = (status) => {
  switch (String(status || "").trim().toLowerCase()) {
    case "succeeded":
      return REFUND_STATUS.REFUNDED;
    case "failed":
    case "canceled":
      return REFUND_STATUS.NOT_REFUNDED;
    default:
      return REFUND_STATUS.UNKNOWN;
  }
};
const shouldSyncChannexCancellation = (booking) =>
  CHANNEX_ACTIVE_CANCELLATION_STATUSES.has(normalizeBookingStatus(booking?.status));

class ReservationController {
  constructor({
    bookingService = new BookingService(),
    paymentService = new PaymentService(),
    publicSiteBookingRequestService = new PublicSiteBookingRequestService(),
    financeNotificationSender = sendFinanceNotification,
    siteCheckoutReconcileService = new SiteCheckoutReconcileService({
      reservationRepository: new ReservationRepository(),
      siteCheckoutRepository: new SiteCheckoutRepository(),
      notifier: new SiteCheckoutNotifier(),
    }),
    siteBookingHostCancelService = null,
  } = {}) {
    this.siteCheckoutReconcileService = siteCheckoutReconcileService;
    this.bookingService = bookingService;
    this.paymentSerivce = paymentService;
    this.publicSiteBookingRequestService = publicSiteBookingRequestService;
    this.financeNotificationSender = financeNotificationSender;
    this.systemManagerRepository = new SystemManagerRepository();
    this.siteBookingHostCancelService =
      siteBookingHostCancelService ??
      new SiteBookingHostCancelService({
        authManager: bookingService.authManager,
        reservationRepository: bookingService.reservationRepository,
        siteCheckoutRepository: new SiteCheckoutRepository(),
        notifier: new SiteCheckoutNotifier(),
        priceLabsBookingNotifier: bookingService.priceLabsBookingNotifier,
        refund: (booking, amountCents) => this.createCancellationRefund(booking, amountCents),
      });
  }

  async reconcileSiteCheckouts() {
    return this.siteCheckoutReconcileService.run();
  }

  async dispatchFinanceNotification(eventType, context) {
    try {
      await this.financeNotificationSender(eventType, context);
    } catch (error) {
      console.error("Finance notification dispatch failed", { eventType, code: error?.code || error?.name || "DELIVERY_FAILED" });
    }
  }

  async getStripeInstance() {
    try {
      return await this.bookingService.getStripeClient();
    } catch (error) {
      console.error("Failed to initialize Stripe:", error);
      return null;
    }
  }

  // POST

  async expireOverdueBookings() {
    const result = await this.bookingService.expireOverdueBookings();
    console.info("Booking expiry run finished.", result);
    return result;
  }

  async create(event) {
    try {
      const returnInfo = await this.bookingService.create(event.event);
      if (returnInfo.isInquiry) {
        return {
          statusCode: 201,
          headers: responseHeaderJSON,
          response: { bookingId: returnInfo.bookingId, status: "Inquiry" },
        };
      }
      const paymentData = await this.paymentSerivce.create(
        returnInfo.hostId,
        returnInfo.bookingId,
        returnInfo.propertyId,
        returnInfo.dates
      );
      return {
        statusCode: returnInfo.statusCode,
        headers: responseHeaderJSON,
        response: paymentData,
      };
    } catch (error) {
      console.error(error);
      return {
        statusCode: error.statusCode || 500,
        headers: responseHeaderJSON,
        response: {
          message: error.message || "Something went wrong, please contact support.",
        },
      };
    }
  }

  // PATCH

  async patch(event) {
    try {
      const cancelBookingId = this.getCancelBookingId(event);
      if (cancelBookingId) {
        return await this.cancelBooking(cancelBookingId, event);
      }

      const body = this.getPatchBody(event);
      const authToken = event?.headers?.Authorization ?? event?.headers?.authorization;
      const actionResponse = await this.handlePatchAction(body, authToken);

      return actionResponse || (await this.handlePaymentPatch(body));
    } catch (error) {
      console.error(error);
      return {
        statusCode: error.statusCode || 500,
        headers: responseHeaderJSON,
        response: error.message || "Something went wrong, please contact support.",
      };
    }
  }

  getPatchBody(event) {
    if (event?.body === undefined || event?.body === null) {
      throw new Error("Missing request body.");
    }

    return typeof event.body === "string" ? JSON.parse(event.body) : event.body;
  }

  requirePatchField(body, fieldName) {
    if (!body?.[fieldName]) throw new Error(`Missing ${fieldName}.`);
    return body[fieldName];
  }

  async handleModifyBookingDatesAction(body, authToken) {
    const result = await this.bookingService.modifyBookingDates(
      this.requirePatchField(body, "bookingId"),
      this.requirePatchField(body, "arrivalDate"),
      this.requirePatchField(body, "departureDate"),
      authToken
    );
    return { statusCode: 200, headers: responseHeaderJSON, response: toJsonSafeResponse(result) };
  }

  async handleUpdateSpecialRequestAction(body, authToken) {
    const result = await this.bookingService.updateSpecialRequest(
      this.requirePatchField(body, "bookingId"),
      body?.specialRequest ?? "",
      authToken
    );
    return { statusCode: 200, headers: responseHeaderJSON, response: toJsonSafeResponse(result) };
  }

  async handleCancelBookingAction(body, authToken) {
    if (!body?.bookingId) throw new BadRequestException("Missing bookingId.");
    return await this.cancelBooking(body.bookingId, { headers: { Authorization: authToken } });
  }

  async handlePatchAction(body, authToken) {
    if (body?.action === "cancel-booking") {
      return await this.handleCancelBookingAction(body, authToken);
    }

    if (body?.action === "decline-inquiry") {
      if (!body?.bookingId) throw new Error("Missing bookingId.");
      const result = await this.bookingService.declineInquiry(body.bookingId, authToken);
      return { statusCode: 200, headers: responseHeaderJSON, response: result };
    }

    if (body?.action === "accept-inquiry") {
      if (!body?.bookingId) throw new Error("Missing bookingId.");
      return await this.acceptInquiry(body.bookingId, authToken);
    }

    if (body?.action === "retry-payment-setup") {
      if (!body?.bookingId) throw new Error("Missing bookingId.");
      return await this.retryPaymentSetup(body.bookingId, authToken);
    }

    if (body?.action === "modify-booking-dates") {
      return await this.handleModifyBookingDatesAction(body, authToken);
    }

    if (body?.action === "mark-checked-out") {
      const result = await this.bookingService.markCheckedOut(
        this.requirePatchField(body, "bookingId"),
        authToken
      );
      return { statusCode: 200, headers: responseHeaderJSON, response: result };
    }

    if (body?.action === "update-special-request") {
      return await this.handleUpdateSpecialRequestAction(body, authToken);
    }

    if (body?.action === "cancel-website-booking") {
      return await this.cancelWebsiteBookingByHost(body?.bookingId, authToken);
    }

    return null;
  }

  async cancelWebsiteBookingByHost(bookingId, authToken) {
    try {
      if (!authToken) throw new Unauthorized("Missing Authorization header.");
      if (!bookingId) throw new BadRequestException("Missing bookingId.");
      const result = await this.siteBookingHostCancelService.cancel(bookingId, authToken);
      return { statusCode: 200, headers: responseHeaderJSON, response: result };
    } catch (error) {
      if (!error?.statusCode) {
        console.error("Website booking: a host cancellation failed.", { bookingId, message: error?.message });
      }
      return {
        statusCode: error?.statusCode || 500,
        headers: responseHeaderJSON,
        response: { message: error?.statusCode ? error.message : HOST_CANCEL_FAILED_MESSAGE },
      };
    }
  }

  async createPublicSiteBookingRequest(event) {
    const requestId = String(event?.requestContext?.requestId || randomUUID());

    try {
      const payload = parsePublicBookingRequestBody(event?.body);
      const result = await this.publicSiteBookingRequestService.createBookingRequest({
        siteId: resolvePublicSiteId(event),
        idempotencyKey: readHeader(event?.headers, "Idempotency-Key"),
        quoteToken: payload.quoteToken,
        guest: payload.guest,
        message: payload.message,
        acceptsHouseRules: payload.acceptsHouseRules,
        houseRulesFingerprint: payload.houseRulesFingerprint,
        session: payload.session,
        requestId,
      });

      return {
        statusCode: result.statusCode,
        headers: responseHeaderJSON,
        body: JSON.stringify(result.response),
      };
    } catch (error) {
      if (error instanceof PublicBookingRequestError) {
        return buildPublicBookingErrorResponse({
          statusCode: error.statusCode,
          code: error.code,
          message: error.message,
          requestId,
        });
      }

      console.error("Unhandled public site booking request failure.", error);
      return buildPublicBookingErrorResponse({
        statusCode: 500,
        code: "internal_error",
        message: PUBLIC_BOOKING_INTERNAL_ERROR_MESSAGE,
        requestId,
      });
    }
  }

  async acceptInquiry(bookingId, authToken) {
    const result = await this.bookingService.acceptInquiry(bookingId, authToken);
    if (result.paymentLink) {
      return { statusCode: 200, headers: responseHeaderJSON, response: result };
    }
    try {
      const paymentData = await this.paymentSerivce.create(
        result.hostId,
        result.bookingId,
        result.propertyId,
        result.dates
      );
      return {
        statusCode: 200,
        headers: responseHeaderJSON,
        response: { ...result, stripeClientSecret: paymentData.stripeClientSecret },
      };
    } catch (stripeError) {
      console.error("Stripe payment intent creation failed after accept:", stripeError);
      return {
        statusCode: 502,
        headers: responseHeaderJSON,
        response: {
          bookingId: result.bookingId,
          status: result.status,
          paymentSetupFailed: true,
          declinedCount: result.declinedCount || 0,
          message: "The booking was accepted, but Stripe could not prepare payment. Check your connected Stripe account. The guest can retry payment setup.",
        },
      };
    }
  }

  async retryPaymentSetup(bookingId, authToken) {
    const booking = await this.bookingService.getPaymentRetryDetails(bookingId, authToken);

    try {
      const paymentData = await this.paymentSerivce.create(
        booking.hostId,
        booking.bookingId,
        booking.propertyId,
        booking.dates,
        { existingPaymentId: booking.paymentId }
      );

      return {
        statusCode: 200,
        headers: responseHeaderJSON,
        response: {
          bookingId: booking.bookingId,
          stripeClientSecret: paymentData.stripeClientSecret,
        },
      };
    } catch (error) {
      console.error("Stripe payment intent retry failed:", {
        code: error?.code || error?.type || error?.name || "PAYMENT_INTENT_RETRY_FAILED",
      });

      return {
        statusCode: 502,
        headers: responseHeaderJSON,
        response: {
          bookingId: booking.bookingId,
          status: "Awaiting Payment",
          paymentSetupFailed: true,
          message: "We could not prepare your payment. Please try again later.",
        },
      };
    }
  }

  async handlePaymentPatch(body) {
    if (!body?.paymentid) {
      throw new Error("Missing paymentid.");
    }

    const confirmation = body?.failedpayment
      ? await this.bookingService.failPayment(body.paymentid)
      : await this.bookingService.confirmPayment(body.paymentid);
    const hasConfirmationOutcome = confirmation !== null && typeof confirmation === "object";
    const confirmed = hasConfirmationOutcome ? Boolean(confirmation.paymentConfirmed) : Boolean(confirmation);

    if (confirmed && body?.failedpayment && hasConfirmationOutcome && confirmation.paymentFailed && confirmation.notificationContext) {
      await this.dispatchFinanceNotification("PAYMENT_FAILED", confirmation.notificationContext);
    } else if (confirmed && !body?.failedpayment && hasConfirmationOutcome && confirmation.newlyPaid && confirmation.notificationContext) {
      await this.dispatchFinanceNotification("GUEST_PAYMENT_RECEIVED", confirmation.notificationContext);
    }

    return {
      statusCode: 200,
      headers: responseHeaderJSON,
      response: {
        paymentConfirmed: confirmed,
      },
    };
  }

  getCancelBookingId(event) {
    const pathBookingId = event?.pathParameters?.id ?? event?.pathParameters?.bookingId;
    const path = event?.rawPath || event?.path || event?.resource || "";
    const pathParts = path.split("/").filter(Boolean);
    const bookingsIndex = pathParts.indexOf("bookings");
    const hasBookingsRoute = bookingsIndex !== -1;
    const routeBookingId = hasBookingsRoute ? pathParts[bookingsIndex + 1] : "";
    const routeAction = hasBookingsRoute ? pathParts[bookingsIndex + 2] : "";

    if (pathBookingId && (routeAction === "cancel" || path.endsWith("/cancel"))) {
      return pathBookingId;
    }

    if (routeBookingId && routeAction === "cancel") {
      return routeBookingId;
    }

    return "";
  }

  async resolveExistingCancellationRefund(booking, refundAmountCents) {
    const requestedAmount =
      booking.refund_requested_amount !== null && booking.refund_requested_amount !== undefined
        ? Number(booking.refund_requested_amount)
        : refundAmountCents;
    if (normalizeStoredRefundStatus(booking.refund_status) === REFUND_STATUS.REFUNDED) {
      const storedRefundedAmount = Number(booking.refunded_amount);
      return {
        requestedAmount,
        ...(Number.isSafeInteger(storedRefundedAmount) && storedRefundedAmount >= 0
          ? { refundedAmount: storedRefundedAmount }
          : {}),
        stripeRefundId: booking.stripe_refund_id,
        refundError: null,
        refundStatus: REFUND_STATUS.REFUNDED,
      };
    }

    const stripeInstance = await this.getStripeInstance();
    const existingRefund = await stripeInstance?.refunds?.retrieve?.(booking.stripe_refund_id);
    if (!existingRefund) {
      return {
        requestedAmount,
        stripeRefundId: booking.stripe_refund_id,
        refundError: null,
        refundStatus: REFUND_STATUS.UNKNOWN,
      };
    }

    const expectedCurrency = String(booking.currency || REFUND_CURRENCY).trim().toLowerCase();
    if (existingRefund?.currency?.toLowerCase() !== expectedCurrency) {
      return {
        requestedAmount,
        stripeRefundId: booking.stripe_refund_id,
        refundError: `Stripe refund currency does not match booking currency ${expectedCurrency}.`,
        refundStatus: REFUND_STATUS.UNKNOWN,
      };
    }

    let refundStatus = resolveStripeRefundStatus(existingRefund.status);
    if (refundStatus === REFUND_STATUS.REFUNDED && !Number.isSafeInteger(existingRefund.amount)) {
      refundStatus = REFUND_STATUS.UNKNOWN;
    }
    const refundedAmount = resolveRefundedAmount(refundStatus, existingRefund.amount);

    return {
      requestedAmount,
      ...(refundedAmount === undefined ? {} : { refundedAmount }),
      stripeRefundId: booking.stripe_refund_id,
      refundError:
        refundStatus === REFUND_STATUS.UNKNOWN && existingRefund.status === "succeeded"
          ? "Stripe confirmed the refund status but returned an invalid amount."
          : null,
      refundStatus,
    };
  }

  async createCancellationRefund(booking, refundAmountCents) {
    const stripeInstance = await this.getStripeInstance();
    if (!stripeInstance) {
      return {
        requestedAmount: refundAmountCents,
        stripeRefundId: null,
        refundError: null,
        refundStatus: REFUND_STATUS.UNKNOWN,
      };
    }

    const refund = await this.createStripeRefund(booking, refundAmountCents);
    let refundStatus = resolveStripeRefundStatus(refund?.status);
    if (
      refundStatus === REFUND_STATUS.REFUNDED &&
      (!Number.isSafeInteger(refund?.amount) || refund?.currency?.toLowerCase() !== REFUND_CURRENCY)
    ) {
      refundStatus = REFUND_STATUS.UNKNOWN;
    }
    const refundedAmount = resolveRefundedAmount(refundStatus, refund.amount);
    const refundContext = {
      hostId: booking.hostid,
      bookingId: booking.id,
      propertyId: booking.property_id,
      paymentId: booking.paymentid,
      refundId: refund.id,
    };

    await this.dispatchFinanceNotification("REFUND_INITIATED", refundContext);
    if (refundStatus === REFUND_STATUS.REFUNDED) {
      await this.dispatchFinanceNotification("REFUND_COMPLETED", refundContext);
    }

    return {
      requestedAmount: refundAmountCents,
      ...(refundedAmount === undefined ? {} : { refundedAmount }),
      stripeRefundId: refund.id,
      refundError:
        refundStatus === REFUND_STATUS.UNKNOWN && refund?.status === "succeeded"
          ? "Stripe confirmed the refund status but returned an invalid or mismatched amount."
          : null,
      refundStatus,
    };
  }

  async processCancellationRefund(booking) {
    const paymentId = String(booking.paymentid || "").trim();
    const hasStripePaymentIntent = /^pi_\w+$/.test(paymentId);
    const isPaidBooking = normalizeBookingStatus(booking.status) === "paid";
    let refundAmountCents;

    try {
      const storedTotalMinor =
        booking.total_price_minor !== null && booking.total_price_minor !== undefined
          ? Number(booking.total_price_minor)
          : Math.round(Number(booking.total_price || 0) * 100);
      if (!Number.isSafeInteger(storedTotalMinor) || storedTotalMinor < 0) {
        throw new TypeError("Booking total price must resolve to a non-negative safe integer in minor units.");
      }

      const storedRequestedAmount =
        booking.refund_requested_amount !== null && booking.refund_requested_amount !== undefined
          ? Number(booking.refund_requested_amount)
          : null;
      if (storedRequestedAmount !== null) {
        if (!Number.isSafeInteger(storedRequestedAmount) || storedRequestedAmount < 0) {
          throw new TypeError("Stored requested refund must be a non-negative safe integer.");
        }
        refundAmountCents = storedRequestedAmount;
      } else {
        refundAmountCents = calculateRefundAmountCents(
          booking.cancellation_policy,
          booking.arrivaldate,
          storedTotalMinor
        );
      }

      if (booking.stripe_refund_id) {
        return await this.resolveExistingCancellationRefund(booking, refundAmountCents);
      }

      let paymentIntentStatus = null;
      if (hasStripePaymentIntent && !isPaidBooking) {
        const stripeInstance = await this.getStripeInstance();
        const paymentIntent = await stripeInstance?.paymentIntents?.retrieve?.(paymentId);
        paymentIntentStatus = String(paymentIntent?.status || "").trim().toLowerCase() || null;

        if (paymentIntentStatus && paymentIntentStatus !== "succeeded") {
          const knownUnpaidStatuses = new Set([
            "requires_payment_method",
            "requires_confirmation",
            "requires_action",
            "canceled",
          ]);
          const knownUnpaid = knownUnpaidStatuses.has(paymentIntentStatus);
          return {
            requestedAmount: refundAmountCents,
            ...(knownUnpaid ? { refundedAmount: 0 } : {}),
            stripeRefundId: null,
            refundError: null,
            refundStatus: knownUnpaid ? REFUND_STATUS.NOT_REFUNDED : REFUND_STATUS.UNKNOWN,
          };
        }
      }

      const hasConfirmedPayment = isPaidBooking || paymentIntentStatus === "succeeded";
      const hasRefundEvidence =
        hasConfirmedPayment ||
        Number(booking.refunded_amount) > 0 ||
        Boolean(booking.refund_error) ||
        (hasStripePaymentIntent && !paymentIntentStatus);

      if (refundAmountCents === 0) {
        return {
          requestedAmount: 0,
          refundedAmount: 0,
          stripeRefundId: null,
          refundError: null,
          refundStatus: hasConfirmedPayment ? REFUND_STATUS.NOT_REFUNDED : null,
        };
      }

      if (!hasStripePaymentIntent || !hasConfirmedPayment) {
        return {
          requestedAmount: refundAmountCents,
          stripeRefundId: null,
          refundError: null,
          refundStatus: hasRefundEvidence ? REFUND_STATUS.UNKNOWN : null,
        };
      }

      return await this.createCancellationRefund(booking, refundAmountCents);
    } catch (error) {
      console.error(`Refund processing failed for booking ${booking.id}:`, error.message);
      return {
        ...(refundAmountCents === undefined ? {} : { requestedAmount: refundAmountCents }),
        stripeRefundId: booking.stripe_refund_id || null,
        refundError: error.message,
        refundStatus: REFUND_STATUS.UNKNOWN,
      };
    }
  }
  async cancelBooking(bookingId, event) {
    const authToken = event?.headers?.Authorization ?? event?.headers?.authorization;

    if (!authToken) {
      throw new Unauthorized("Missing Authorization header.");
    }

    const user = await this.bookingService.authManager.authenticateUser(authToken);
    const bookingResult = await this.bookingService.reservationRepository.getBookingById(bookingId);
    if (!bookingResult?.response) {
      throw new NotFoundException("Booking not found.");
    }
    const booking = bookingResult.response;
    if (booking.guestid !== user.sub) {
      throw new Forbidden("Only the guest of this booking may cancel this booking.");
    }
    assertBookingNotClosed(booking);

    // Cancel first: the cancellation and its Channex outbox row commit together before any
    // money moves, so a failed cancellation never leaves a refund behind.
    const channexChange = shouldSyncChannexCancellation(booking)
      ? bookingAvailabilityChange(booking.property_id, ARI_CHANGE_SOURCE.BOOKING, {
          arrivalMs: Number(booking.arrivaldate),
          departureMs: Number(booking.departuredate),
        })
      : null;
    await this.bookingService.reservationRepository.cancelBookingByGuest(bookingId, user.sub, [channexChange]);

    const refundInfo = await this.processCancellationRefund(booking);
    const canceled = await this.bookingService.reservationRepository.recordGuestRefund(bookingId, refundInfo);

    await this.bookingService.priceLabsBookingNotifier.notifyBookingChange(booking.hostid, "booking_cancelled");

    return {
      statusCode: canceled.statusCode || 200,
      headers: responseHeaderJSON,
      response: toJsonSafeResponse(canceled.response),
    };
  }

  async createStripeRefund(booking, amountCents) {
    const paymentIntentId = booking.paymentid;
    const stripeInstance = await this.getStripeInstance();
    if (!stripeInstance) throw new Error("Stripe is not configured.");

    const paymentIntent = await stripeInstance.paymentIntents.retrieve(paymentIntentId);
    const currency = paymentIntent?.currency?.toLowerCase();

    if (paymentIntent?.status !== "succeeded") {
      throw new Error(
        `Cannot refund PaymentIntent ${paymentIntentId} with status ${paymentIntent?.status || "unknown"}; expected succeeded.`
      );
    }

    if (currency !== REFUND_CURRENCY) {
      throw new Error(
        `Cannot refund ${currency || "unknown"} PaymentIntent ${paymentIntentId}; expected ${REFUND_CURRENCY}.`
      );
    }

    if (isWebsiteBooking(booking) && !isHostTransferOf(paymentIntent, booking)) {
      throw new Error(
        `Payment ${paymentIntentId} is not the transfer to the host of website booking ${booking.id}; refund it in Stripe.`
      );
    }

    if (isWebsiteBooking(booking)) {
      const earlierRefunds = await stripeInstance.refunds.list({ payment_intent: paymentIntentId, limit: 1 });
      if (earlierRefunds?.data?.[0]) return earlierRefunds.data[0];
    }

    return await stripeInstance.refunds.create(
      {
        payment_intent: paymentIntentId,
        amount: amountCents,
        reason: STRIPE_REFUND_REASON,
        ...(isWebsiteBooking(booking) ? HOST_TRANSFER_REVERSAL : {}),
      },
      {
        idempotencyKey: isWebsiteBooking(booking)
          ? `refund-${paymentIntentId}`
          : `refund-${paymentIntentId}-${amountCents}`,
      }
    );
  }

  // GET

  async read(event) {
    try {
      const returnInfo = await this.bookingService.read(event);
      return {
        statusCode: returnInfo.statusCode || 209,
        headers: responseHeaderJSON,
        response: returnInfo.response,
      };
    } catch (error) {
      console.error(error);
      return {
        statusCode: error.statusCode || 500,
        headers: responseHeaderJSON,
        message: error.message || "Something went wrong, please contact support.",
        response: error.response || "",
      };
    }
  }
}
export default ReservationController;
