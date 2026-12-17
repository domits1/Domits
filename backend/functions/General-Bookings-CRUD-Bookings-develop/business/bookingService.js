import GeneralModel from "./model/generalModel.js";
import SiteCheckoutAcceptService from "./siteCheckoutAcceptService.js";
import SiteCheckoutNotifier from "./siteCheckoutEmails.js";
import DirectBookingCommissionService from "./directBookingCommissionService.js";
import SiteCheckoutRepository from "../data/siteCheckoutRepository.js";
import { isSiteCheckoutOnFor, isSiteCheckoutSessionId, STANDALONE_SITE_BOOKING_SOURCE } from "../util/siteCheckout.js";
import IdentifierModel from "./model/identifierModel.js";
import GetParamsModel from "./model/getParamsModel.js";
import AuthManager from "../auth/authManager.js";
import sendEmail from "./sendEmail.js";
import Forbidden from "../util/exception/Forbidden.js";
import Unauthorized from "../util/exception/Unauthorized.js";
import TypeException from "../util/exception/TypeException.js";
import NotFoundException from "../util/exception/NotFoundException.js";
import { BadRequestException } from "../util/exception/badRequestException.js";
import ReservationRepository, { CONFLICT_EXISTING_BOOKING } from "../data/reservationRepository.js";
import StripeRepository from "../data/stripeRepository.js";
import CognitoRepository from "../data/cognitoRepository.js";
import PropertyRepository from "../data/propertyRepository.js";
import getHostEmailById from "./getHostEmailById.js";
import ExternalCalendarService from "./externalCalendarService.js";
import { bookingAvailabilityChange } from "../.shared/channelManagement/utils/channexBookingChange.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";
import { PriceLabsBookingNotifier } from "./priceLabsBookingNotifier.js";
import { TaskAutomationNotifier } from "./taskAutomationNotifier.js";
import { GuestScreeningService } from "./guestScreeningService.js";
import { parseBookingDateToMs } from "../util/bookingDateParser.js";

const requireStr = (value) => (typeof value === "string" && value.trim() ? value.trim() : null);
const BOOKING_STATUS_AWAITING_PAYMENT = "Awaiting Payment";
const BOOKING_STATUS_INQUIRY = "Inquiry";
const BOOKING_STATUS_PAID = "Paid";
const BOOKING_STATUS_CANCELLED = "Cancelled";
const BOOKING_STATUS_EXPIRED = "Expired";
const PLACEHOLDER_PAYMENT_ID_PREFIX = "FAILED";
const RESERVED_HOLD_MS = 24 * 60 * 60 * 1000;
const EXPIRY_PAGE_SIZE = 100;
const PAYMENT_STATUSES_THAT_KEEP_THE_BOOKING = new Set(["succeeded", "processing"]);

const isUnreadablePaymentId = (paymentId) => {
  const normalized = String(paymentId ?? "")
    .trim()
    .toUpperCase();
  return !normalized || normalized.startsWith(PLACEHOLDER_PAYMENT_ID_PREFIX);
};

const getPropertyId = (booking) =>
  requireStr(booking?.property_id) || requireStr(booking?.propertyId) || requireStr(booking?.domitsPropertyId);
const normalizeStatus = (status) => String(status || "").trim().toLowerCase();
const isActiveBookingStatus = (status) =>
  normalizeStatus(status) === normalizeStatus(BOOKING_STATUS_AWAITING_PAYMENT) ||
  normalizeStatus(status) === normalizeStatus(BOOKING_STATUS_PAID);
const isPaidBookingStatus = (status) => normalizeStatus(status) === normalizeStatus(BOOKING_STATUS_PAID);
const isCancelledBookingStatus = (status) =>
  normalizeStatus(status) === "cancelled" || normalizeStatus(status) === "canceled";

const MIN_CHECK_IN_OUT_GAP_MS = 60 * 60 * 1000;
const CLOSED_BOOKING_MESSAGE = "This stay is closed and can no longer be changed.";
export const assertBookingNotClosed = (booking) => {
  if (booking.checked_out_at) throw new BadRequestException(CLOSED_BOOKING_MESSAGE);
};

const WEBSITE_DATES_LOCKED_MESSAGES = Object.freeze({
  [normalizeStatus(BOOKING_STATUS_PAID)]:
    "This booking was paid on your website, so its dates cannot change here: the payment is for the old dates. Ask Domits support to cancel and refund it, then let the guest book the new dates on your website.",
  [normalizeStatus(BOOKING_STATUS_AWAITING_PAYMENT)]:
    "This booking from your website is waiting for the guest's payment, so its dates cannot change here: the payment link is for the old dates. The link expires within a day; then ask the guest to send a new request for the new dates.",
});
const WEBSITE_REQUEST_DATES_LOCKED_MESSAGE =
  "This request came from your website, so its dates cannot change here: its price is for the dates the guest asked for. Decline the request and let the guest send a new one for the new dates.";

const assertNotWebsiteBooking = (booking) => {
  if (booking.booking_source !== STANDALONE_SITE_BOOKING_SOURCE) return;
  throw new BadRequestException(
    WEBSITE_DATES_LOCKED_MESSAGES[normalizeStatus(booking.status)] ?? WEBSITE_REQUEST_DATES_LOCKED_MESSAGE
  );
};

class BookingService {
  constructor({
    reservationRepository = new ReservationRepository(),
    stripeRepository = new StripeRepository(),
    cognitoRepository = new CognitoRepository(),
    propertyRepository = new PropertyRepository(),
    authManager = new AuthManager(),
    getParamsModel = new GetParamsModel(),
    externalCalendarService = new ExternalCalendarService(),
    priceLabsBookingNotifier = new PriceLabsBookingNotifier(),
    taskAutomationNotifier = new TaskAutomationNotifier(),
    guestScreeningService = new GuestScreeningService(),
    sendEmailFn = sendEmail,
    getHostEmailByIdFn = getHostEmailById,
    siteCheckoutAcceptService = null,
  } = {}) {
    this.reservationRepository = reservationRepository;
    this.siteCheckoutAcceptService =
      siteCheckoutAcceptService ??
      new SiteCheckoutAcceptService({
        reservationRepository,
        siteCheckoutRepository: new SiteCheckoutRepository(),
        commissionService: new DirectBookingCommissionService(),
        notifier: new SiteCheckoutNotifier(),
        propertyRepository,
        externalCalendarService,
      });
    this.stripeRepository = stripeRepository;
    this.cognitoRepository = cognitoRepository;
    this.propertyRepository = propertyRepository;
    this.authManager = authManager;
    this.getParamsModel = getParamsModel;
    this.externalCalendarService = externalCalendarService;
    this.priceLabsBookingNotifier = priceLabsBookingNotifier;
    this.taskAutomationNotifier = taskAutomationNotifier;
    this.guestScreeningService = guestScreeningService;
    this.sendEmail = sendEmailFn;
    this.getHostEmailById = getHostEmailByIdFn;
  }

  async create(event) {
    //await this.verifyEventDataTypes(event);
    const authenticatedUser = await this.authManager.authenticateUser(event.Authorization);
    const propertyId = String(event?.identifiers?.property_Id || "").trim();
    if (!propertyId) {
      throw new BadRequestException("property_Id is required.");
    }

    const arrivalDateMs = this.parseBookingDateToMs(event?.general?.arrivalDate, "arrivalDate");
    const departureDateMs = this.parseBookingDateToMs(event?.general?.departureDate, "departureDate");
    if (departureDateMs <= arrivalDateMs) {
      throw new BadRequestException("departureDate must be after arrivalDate.");
    }
    if (departureDateMs - arrivalDateMs < MIN_CHECK_IN_OUT_GAP_MS) {
      throw new BadRequestException("check-in and check-out must be at least 1 hour apart.");
    }

    const fetchedProperty = await this.propertyRepository.getPropertyById(propertyId);

    await this.propertyRepository.assertBookingDatesAvailable({
      propertyId,
      arrivalDateMs,
      departureDateMs,
    });

    await this.reservationRepository.assertNoBookingConflict({
      propertyId,
      arrivalDateMs,
      departureDateMs,
    });

    await this.externalCalendarService.ensureNoExternalConflict({
      propertyId,
      arrivalMs: arrivalDateMs,
      departureMs: departureDateMs,
    });

    const userEmail = authenticatedUser.email;
    const cancellationPolicy = await this.propertyRepository.getCancellationPolicyByPropertyId(propertyId);
    const hostEmail = await this.getHostEmailById(fetchedProperty.hostId);
    const isInquiry = fetchedProperty.bookingType === "inquiry";

    const bookingInfo = {
      guests: event.general.guests,
      propertyName: fetchedProperty.title,
      arriveDate: event.general.arrivalDate,
      departureDate: event.general.departureDate,
    };
    await this.sendEmail(userEmail, hostEmail, bookingInfo);

    const bookingStatus = isInquiry ? BOOKING_STATUS_INQUIRY : BOOKING_STATUS_AWAITING_PAYMENT;
    const eventWithParsedDates = {
      ...event,
      general: {
        ...event.general,
        arrivalDate: arrivalDateMs,
        departureDate: departureDateMs,
      },
    };

    // An inquiry does not block nights yet; it reaches Channex when the host accepts it.
    const channexChanges =
      bookingStatus === BOOKING_STATUS_AWAITING_PAYMENT
        ? [bookingAvailabilityChange(propertyId, ARI_CHANGE_SOURCE.BOOKING, { arrivalMs: arrivalDateMs, departureMs: departureDateMs })]
        : [];
    const result = await this.reservationRepository.addBookingToTable(
      eventWithParsedDates,
      authenticatedUser.sub,
      fetchedProperty.hostId,
      cancellationPolicy,
      bookingStatus,
      fetchedProperty.bookingType,
      channexChanges
    );

    if (bookingStatus !== BOOKING_STATUS_AWAITING_PAYMENT) {
      return { ...result, isInquiry };
    }

    await this.priceLabsBookingNotifier.notifyBookingChange(fetchedProperty.hostId, "booking_created");

    await this.taskAutomationNotifier.notifyTaskCreation(fetchedProperty.hostId, {
      title: "Prepare for arrival",
      type: "Check-in",
      property_id: propertyId,
      property_snapshot_label: fetchedProperty.title,
      due_date: arrivalDateMs,
      source: "automation",
    });

    return { ...result, isInquiry };
  }

  parseBookingDateToMs(value, fieldName) {
    return parseBookingDateToMs(value, fieldName);
  }

  getStripeClient() {
    return this.stripeRepository.getClient();
  }

  async confirmPayment(paymentid) {
    if (isSiteCheckoutSessionId(paymentid)) {
      return { paymentConfirmed: false, newlyPaid: false, notificationContext: null };
    }
    const booking = await this.reservationRepository.getBookingByPaymentId(paymentid);
    if (!booking) {
      return { paymentConfirmed: false, newlyPaid: false, notificationContext: null };
    }
    const notificationContext = {
      hostId: booking.hostid,
      bookingId: booking.id,
      propertyId: booking.property_id,
      paymentId: paymentid,
    };
    if (booking.status === BOOKING_STATUS_PAID) {
      return { paymentConfirmed: true, newlyPaid: false, notificationContext };
    }
    const paymentIntent = await this.stripeRepository.getPaymentIntentByPaymentId(paymentid);
    if (paymentIntent.status === "succeeded") {
      if (booking.status === BOOKING_STATUS_EXPIRED) {
        console.error("A payment succeeded on an expired booking; it was not marked paid and needs a refund.", {
          bookingId: booking.id,
          paymentId: paymentid,
        });
        return { paymentConfirmed: false, newlyPaid: false, notificationContext };
      }
      const newlyPaid = await this.reservationRepository.markBookingPaidWithOutbox(booking.id);
      return { paymentConfirmed: true, newlyPaid: newlyPaid === true, notificationContext };
    }
    return { paymentConfirmed: false, newlyPaid: false, notificationContext };
  }

  async failPayment(paymentid) {
    if (isSiteCheckoutSessionId(paymentid)) {
      return { paymentConfirmed: false, paymentFailed: false, notificationContext: null };
    }
    const booking = await this.reservationRepository.getBookingByPaymentId(paymentid);
    if (!booking) {
      return { paymentConfirmed: false, paymentFailed: false, notificationContext: null };
    }
    const notificationContext = {
      hostId: booking.hostid,
      bookingId: booking.id,
      propertyId: booking.property_id,
      paymentId: paymentid,
    };
    if (booking.status === BOOKING_STATUS_AWAITING_PAYMENT) {
      const channexChange = bookingAvailabilityChange(booking.property_id, ARI_CHANGE_SOURCE.BOOKING, {
        arrivalMs: Number(booking.arrivaldate),
        departureMs: Number(booking.departuredate),
      });
      await this.reservationRepository.updateBookingStatus(booking.id, "Failed", [channexChange]);
      return { paymentConfirmed: true, paymentFailed: true, notificationContext };
    }
    return { paymentConfirmed: false, paymentFailed: false, notificationContext };
  }

  async expireOverdueBookings(now = Date.now()) {
    const result = { expired: 0, skipped: 0, failed: 0 };
    let after = null;
    let page;
    do {
      page = await this.reservationRepository.findOverdueAwaitingPaymentBookings(now - RESERVED_HOLD_MS, {
        limit: EXPIRY_PAGE_SIZE,
        after,
      });
      for (const booking of page) {
        await this.expireOverdueBooking(booking, result);
      }
      const last = page.at(-1);
      after = last ? { createdat: last.createdat, id: last.id } : null;
    } while (page.length === EXPIRY_PAGE_SIZE);
    return result;
  }

  async expireOverdueBooking(booking, result) {
    try {
      const expired = await this.expireBooking(booking);
      result[expired ? "expired" : "skipped"] += 1;
      if (expired) {
        await this.priceLabsBookingNotifier.notifyBookingChange(booking.hostid, "booking_cancelled");
      }
    } catch (error) {
      result.failed += 1;
      console.error("Expiring an unpaid booking failed; the next run tries again.", {
        bookingId: booking.id,
        code: error?.code || error?.type || error?.name || "BOOKING_EXPIRY_FAILED",
      });
    }
  }

  async expireBooking(booking) {
    if (!isUnreadablePaymentId(booking.paymentid)) {
      const paymentIntent = await this.stripeRepository.getPaymentIntentByPaymentId(booking.paymentid);
      if (PAYMENT_STATUSES_THAT_KEEP_THE_BOOKING.has(paymentIntent?.status)) return false;
      if (paymentIntent?.status !== "canceled") {
        await this.stripeRepository.cancelPaymentIntent(booking.paymentid);
      }
    }
    const channexChange = bookingAvailabilityChange(booking.property_id, ARI_CHANGE_SOURCE.BOOKING, {
      arrivalMs: Number(booking.arrivaldate),
      departureMs: Number(booking.departuredate),
    });
    return this.reservationRepository.expireAwaitingPaymentBooking(booking.id, booking.paymentid, [channexChange]);
  }

  async read(event) {
    let authToken;
    await this.verifyQueryDataTypes(event);
    switch (event.event.readType) {
      case "property": {
        return { response: "Removed readtype due to security flaws.", statusCode: 501 };
      }
      case "guest": {
        authToken = await this.authManager.authenticateUser(event.Authorization);
        return await this.reservationRepository.readByGuestId(authToken.sub);
      }

      case "createdAt": {
        return await this.reservationRepository.readByDate(event.event.createdAt, event.event.property_Id);
      }
      case "paymentId": {
        const user = await this.authManager.authenticateUser(event.Authorization);
        if (!user?.sub) {
          throw new Unauthorized("You must be logged in.");
        }
        if (isUnreadablePaymentId(event.event.paymentID)) {
          throw new NotFoundException("No booking found.");
        }
        return await this.reservationRepository.readOwnBookingsByPaymentId(event.event.paymentID, user.sub);
      }
      case "hostId": {
        authToken = await this.authManager.authenticateUser(event.Authorization);
        if (event.event?.property_Id) {
          return await this.reservationRepository.readByHostIdSingleProperty(authToken.sub, event.event.property_Id);
        }
        const reservations = await this.reservationRepository.readByHostId(authToken.sub);
        return await this.guestScreeningService.addToReservations(reservations);
      }
      case "departureDate": {
        return await this.reservationRepository.readByDepartureDate(event.event.departureDate, event.event.property_Id);
      }
      case "getId": {
        authToken = await this.authManager.authenticateUser(event.Authorization);
        return {
          response: authToken.sub,
        };
      }
      case "blockedDates": {
        if (!event.event?.property_Id) {
          throw new BadRequestException("property_Id is required.");
        }
        return await this.reservationRepository.getBlockedDatesByPropertyId(event.event.property_Id);
      }
      case "getPayment": {
        const user = await this.authManager.authenticateUser(event.Authorization);
        const bookingResult = await this.reservationRepository.getBookingById(event.event.bookingId);
        const booking = bookingResult?.response || bookingResult;

        if (!booking?.id) {
          throw new NotFoundException("Booking not found.");
        }

        if ((booking.guestid || booking.guestId) !== user.sub) {
          throw new Forbidden("Only the guest of this booking may view payment information.");
        }

        const paymentId = requireStr(booking.paymentid || booking.paymentId);
        if (!paymentId || paymentId.startsWith("FAILED")) {
          throw new NotFoundException("Payment not found.");
        }

        const payment = await this.stripeRepository.getPaymentByPaymentId(paymentId);
        return {
          statusCode: 200,
          response: payment.stripeclientsecret || payment.stripeClientSecret,
        };
      }
      default: {
        throw new TypeException("Unable to determine what read type to use.");
      }
    }
  }

  async acceptInquiry(bookingId, authToken) {
    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(bookingId);
    if (!bookingResult?.response) throw new NotFoundException("Booking not found.");
    const booking = bookingResult.response;
    if (booking.hostid !== user.sub) throw new Forbidden("Only the host may accept this inquiry.");
    if (booking.status !== BOOKING_STATUS_INQUIRY) throw new BadRequestException("Booking is not in Inquiry status.");
    if (booking.booking_source === STANDALONE_SITE_BOOKING_SOURCE && isSiteCheckoutOnFor(booking.hostid)) {
      return this.siteCheckoutAcceptService.accept(booking);
    }

    const result = await this.reservationRepository.acceptInquiryWithOverlapDecline({
      bookingId,
      propertyId: booking.property_id,
      arrivalDateMs: booking.arrivaldate,
      departureDateMs: booking.departuredate,
    });

    if (!result.accepted) {
      if (result.reason === CONFLICT_EXISTING_BOOKING) {
        throw new BadRequestException("Dates are no longer available for this booking.");
      }
      throw new BadRequestException("Booking is not in Inquiry status.");
    }

    return {
      bookingId,
      status: BOOKING_STATUS_AWAITING_PAYMENT,
      hostId: booking.hostid,
      propertyId: booking.property_id,
      declinedCount: result.declinedCount,
      dates: {
        arrivalDate: booking.arrivaldate,
        departureDate: booking.departuredate,
      },
    };
  }

  async getPaymentRetryDetails(bookingId, authToken) {
    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(bookingId);
    const booking = bookingResult?.response || bookingResult;

    if (!booking?.id) throw new NotFoundException("Booking not found.");
    if (booking.guestid !== user.sub) {
      throw new Forbidden("Only the guest of this booking may retry payment setup.");
    }
    if (normalizeStatus(booking.status) !== normalizeStatus(BOOKING_STATUS_AWAITING_PAYMENT)) {
      throw new BadRequestException("Payment setup can only be retried for bookings awaiting payment.");
    }

    return {
      bookingId: booking.id,
      hostId: booking.hostid,
      propertyId: getPropertyId(booking),
      dates: {
        arrivalDate: booking.arrivaldate,
        departureDate: booking.departuredate,
      },
      paymentId: isUnreadablePaymentId(booking.paymentid) ? null : booking.paymentid,
    };
  }

  async declineInquiry(bookingId, authToken) {
    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(bookingId);
    if (!bookingResult?.response) throw new NotFoundException("Booking not found.");
    const booking = bookingResult.response;
    if (booking.hostid !== user.sub) throw new Forbidden("Only the host may decline this inquiry.");
    if (booking.status !== "Inquiry") throw new BadRequestException("Booking is not in Inquiry status.");
    const declined = await this.reservationRepository.declineInquiryIfOpen(bookingId);
    if (!declined) {
      throw new BadRequestException(
        "This request is no longer open: it was accepted or changed in the meantime. Reload to see its status."
      );
    }
    return { bookingId, status: "Declined" };
  }

  async markCheckedOut(bookingId, authToken) {
    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(bookingId);
    if (!bookingResult?.response) throw new NotFoundException("Booking not found.");
    const booking = bookingResult.response;
    if (booking.hostid !== user.sub) throw new Forbidden("Only the host may mark this booking as checked out.");
    if (booking.status !== BOOKING_STATUS_PAID) throw new BadRequestException("Only a paid booking can be marked as checked out.");
    if (booking.checked_out_at) throw new BadRequestException("Booking has already been checked out.");
    const arrivalMs = Number(booking.arrivaldate);
    if (!Number.isFinite(arrivalMs) || Date.now() < arrivalMs) {
      throw new BadRequestException("A booking can only be checked out from its arrival date.");
    }

    const property = await this.propertyRepository.getPropertyById(booking.property_id);

    const updated = await this.reservationRepository.markBookingCheckedOut(bookingId);
    if (!updated) throw new BadRequestException("Booking has already been checked out.");

    await this.taskAutomationNotifier.notifyTaskCreation(booking.hostid, {
      title: "Clean the property",
      type: "Cleaning",
      property_id: booking.property_id,
      property_snapshot_label: property?.title,
      due_date: Date.now(),
      source: "automation",
    });

    return { bookingId };
  }

  async modifyBookingDates(bookingId, arrivalDate, departureDate, authToken) {
    const normalizedBookingId = requireStr(bookingId);
    if (!normalizedBookingId) {
      throw new BadRequestException("bookingId is required.");
    }
    if (!authToken) {
      throw new Unauthorized("Missing Authorization header.");
    }

    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(normalizedBookingId);
    if (!bookingResult?.response) throw new NotFoundException("Booking not found.");

    const bookingBefore = bookingResult.response;
    if (bookingBefore.hostid !== user.sub) {
      throw new Forbidden("Only the host may modify this booking.");
    }
    assertBookingNotClosed(bookingBefore);
    assertNotWebsiteBooking(bookingBefore);

    const arrivalDateMs = this.parseBookingDateToMs(arrivalDate, "arrivalDate");
    const departureDateMs = this.parseBookingDateToMs(departureDate, "departureDate");
    if (departureDateMs <= arrivalDateMs) {
      throw new BadRequestException("departureDate must be after arrivalDate.");
    }

    const propertyId = getPropertyId(bookingBefore);
    if (!propertyId) {
      throw new BadRequestException("Booking is missing property_id.");
    }

    await this.reservationRepository.assertNoBookingConflict({
      propertyId,
      arrivalDateMs,
      departureDateMs,
      excludeBookingId: normalizedBookingId,
    });

    await this.externalCalendarService.ensureNoExternalConflict({
      propertyId,
      arrivalMs: arrivalDateMs,
      departureMs: departureDateMs,
      excludeBookingId: normalizedBookingId,
    });

    // The old nights reopen and the new ones close: one change per stay, so no row covers a
    // night that did not change (design D9).
    const channexChanges = isActiveBookingStatus(bookingBefore.status)
      ? [
          bookingAvailabilityChange(propertyId, ARI_CHANGE_SOURCE.BOOKING, {
            arrivalMs: Number(bookingBefore.arrivaldate),
            departureMs: Number(bookingBefore.departuredate),
          }),
          bookingAvailabilityChange(propertyId, ARI_CHANGE_SOURCE.BOOKING, { arrivalMs: arrivalDateMs, departureMs: departureDateMs }),
        ]
      : [];
    await this.reservationRepository.updateBookingDates(normalizedBookingId, arrivalDateMs, departureDateMs, channexChanges, {
      notifyAutomations: isPaidBookingStatus(bookingBefore.status),
    });

    const updatedBookingResult = await this.reservationRepository.getBookingById(normalizedBookingId);
    const bookingAfter = updatedBookingResult?.response || {
      ...bookingBefore,
      arrivaldate: arrivalDateMs,
      departuredate: departureDateMs,
    };

    await this.priceLabsBookingNotifier.notifyBookingChange(bookingAfter.hostid, "booking_modified");

    return {
      booking: bookingAfter,
      bookingBefore,
      bookingAfter,
    };
  }

  async updateSpecialRequest(bookingId, specialRequest, authToken) {
    const normalizedBookingId = requireStr(bookingId);
    if (!normalizedBookingId) {
      throw new BadRequestException("bookingId is required.");
    }
    if (!authToken) {
      throw new Unauthorized("Missing Authorization header.");
    }

    if (typeof specialRequest !== "string") {
      throw new BadRequestException("Special request must be a string.");
    }
    if (specialRequest.length > 500) {
      throw new BadRequestException("Special request must not exceed 500 characters.");
    }

    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(normalizedBookingId);
    if (!bookingResult?.response) throw new NotFoundException("Booking not found.");

    const bookingBefore = bookingResult.response;
    if (bookingBefore.guestid !== user.sub) {
      throw new Forbidden("Only the guest of this booking may update the special request.");
    }
    assertBookingNotClosed(bookingBefore);

    return await this.reservationRepository.updateBookingSpecialRequest(normalizedBookingId, specialRequest);
  }

  async cancelBooking(bookingId, authToken, { reason = null } = {}) {
    const normalizedBookingId = requireStr(bookingId);
    if (!normalizedBookingId) {
      throw new BadRequestException("bookingId is required.");
    }
    if (!authToken) {
      throw new Unauthorized("Missing Authorization header.");
    }

    const user = await this.authManager.authenticateUser(authToken);
    const bookingResult = await this.reservationRepository.getBookingById(normalizedBookingId);
    if (!bookingResult?.response) throw new NotFoundException("Booking not found.");

    const bookingBefore = bookingResult.response;
    const isHost = bookingBefore.hostid === user.sub;
    const isGuest = bookingBefore.guestid === user.sub;
    if (!isHost && !isGuest) {
      throw new Forbidden("Only the host or guest of this booking may cancel this booking.");
    }
    assertBookingNotClosed(bookingBefore);

    const alreadyCancelled = isCancelledBookingStatus(bookingBefore.status);
    if (!alreadyCancelled) {
      // Only a booking that blocked nights has nights to reopen on Channex.
      const channexChange = isActiveBookingStatus(bookingBefore.status)
        ? bookingAvailabilityChange(getPropertyId(bookingBefore), ARI_CHANGE_SOURCE.BOOKING, {
            arrivalMs: Number(bookingBefore.arrivaldate),
            departureMs: Number(bookingBefore.departuredate),
          })
        : null;
      await this.reservationRepository.updateBookingStatus(normalizedBookingId, BOOKING_STATUS_CANCELLED, [channexChange]);
    }

    const updatedBookingResult = alreadyCancelled
      ? bookingResult
      : await this.reservationRepository.getBookingById(normalizedBookingId);
    const bookingAfter = updatedBookingResult?.response || {
      ...bookingBefore,
      status: BOOKING_STATUS_CANCELLED,
    };

    if (!alreadyCancelled) {
      await this.priceLabsBookingNotifier.notifyBookingChange(bookingAfter.hostid || bookingBefore.hostid, "booking_cancelled");
    }

    return {
      booking: bookingAfter,
      bookingBefore,
      bookingAfter,
      alreadyCancelled,
      reason: requireStr(reason),
    };
  }

  async verifyEventDataTypes(event) {
    try {
      if (event?.identifiers && event?.tax && event?.general) {
        IdentifierModel.verifyIdentifierData(event);
        GeneralModel.verifyGeneralData(event);
      }
    } catch (error) {
      console.error(error);
      throw new Forbidden("Unable to verify data");
    }
  }

  async verifyQueryDataTypes(params) {
    try {
      //await this.getParamsModel.verifyGetParams(params);
    } catch (error) {
      console.error(error);
      throw new Forbidden("Unable to verify data");
    }
  }
}

export default BookingService;
