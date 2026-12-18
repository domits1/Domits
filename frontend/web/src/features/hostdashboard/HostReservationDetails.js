import React, { useContext, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import {
  FiArrowLeft,
  FiAlertCircle,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiHome,
  FiMail,
  FiMapPin,
  FiMessageCircle,
  FiPhone,
  FiUsers,
} from "react-icons/fi";
import { MdOutlineSmokeFree } from "react-icons/md";
import { toast } from "react-toastify";

import { LanguageContext } from "../../context/LanguageContext";
import { getAccessToken, getCognitoUserId } from "../../services/getAccessToken.js";
import {
  normalizeImageUrl,
  placeholderImage,
  resolvePrimaryAccommodationImageUrl,
} from "../../utils/accommodationImage.js";
import {
  parseCancellationPolicy,
  parseCancellationPolicyString,
  parseHouseRules,
} from "../../utils/policyDisplayUtils.js";
import PulseBarsLoader from "../../components/loaders/PulseBarsLoader.jsx";
import styles from "./HostReservationDetails.module.css";
import { persistCalendarFocusContext, persistSelectedPropertyId } from "./hostcalen/hooks/hostCalendarHelpers.js";
import { PROPERTY_API_BASE } from "./hostproperty/constants.js";
import { fetchUserProfileById, getEmptyUserProfile } from "./services/fetchUserProfileById.js";
import downloadReservationReceiptPdf from "./services/downloadReservationReceiptPdf.js";
import getReservationsFromToken from "./services/getReservationsFromToken.js";
import { updateInquiryStatus } from "./services/reservationService.js";
import hostReservationDetailsTranslations from "./translations/hostReservationDetailsTranslations.js";
import { fetchPropertySummaries } from "../guestdashboard/services/propertySummaryService";
import { OTA_DISPLAY_NAMES } from "../../utils/otaDisplayName.js";
import {
  isChannexBooking,
  isWebsiteBooking,
  resolveChannexBookingTotal,
  resolveWebsiteBookingTotal,
} from "./utils/reservationCalculations.js";
import { bookingCurrencyCode, formatBookingAmount } from "./utils/bookingCurrency.js";
import GuestScreeningCard from "./hostreservations/components/GuestScreeningCard";
import WebsiteBookingCancelCard from "./hostreservations/components/WebsiteBookingCancelCard";
import { refundStatusAfterCancel, websiteRefundAmount } from "./hostreservations/utils/websiteBookingCancel.js";
import { describeUpdateFailure, notifyAccepted } from "./utils/requestOutcomeToasts.jsx";

const STATUS_CLASS = {
  PAID: styles.statusPaid,
  AWAITING_PAYMENT: styles.statusAwaiting,
  FAILED: styles.statusFailed,
  DECLINED: styles.statusFailed,
  CANCELLED: styles.statusFailed,
  INQUIRY: styles.statusAwaiting,
  EXPIRED: styles.statusFailed,
  CLOSED: styles.statusPaid,
};

const PAYMENT_BOX_CLASS = {
  PAID: styles.paymentBoxPaid,
  AWAITING_PAYMENT: styles.paymentBoxAwaiting,
  FAILED: styles.paymentBoxFailed,
  DECLINED: styles.paymentBoxFailed,
  CANCELLED: styles.paymentBoxFailed,
  INQUIRY: styles.paymentBoxAwaiting,
  EXPIRED: styles.paymentBoxFailed,
};

const RECEIPT_STATUS_LABELS = {
  PAID: "Confirmed",
  CLOSED: "Closed",
  AWAITING_PAYMENT: "Reserved",
  FAILED: "Failed",
  DECLINED: "Declined",
  CANCELLED: "Cancelled",
  INQUIRY: "Request",
  EXPIRED: "Expired",
};

const RECEIPT_PAYMENT_STATUS_LABELS = {
  PAID: "Payment received",
  AWAITING_PAYMENT: "Awaiting payment",
  FAILED: "Payment failed",
  DECLINED: "Request declined",
  CANCELLED: "Reservation cancelled",
  INQUIRY: "Pending request",
  EXPIRED: "Payment not received in time",
};

const DEFAULT_CHANNEL = "Direct";
const WEBSITE_CHANNEL = "Your website";
const DEFAULT_PAYMENT_METHOD = "Card";
const CHANNEL_PAYMENT_STATUS_TEXT = "Collected by the channel";
const DEFAULT_LAST4 = "****";
const TOTAL_LABEL_KEYS = { PAID: "totalPaid", AWAITING_PAYMENT: "totalToPay" };
const UNPAID_STATUSES = new Set(["INQUIRY", "AWAITING_PAYMENT", "DECLINED", "FAILED", "EXPIRED"]);
const WEBSITE_CANCELLABLE_STATUSES = new Set(["PAID", "AWAITING_PAYMENT"]);

const getStatusConfig = (t) => ({
  PAID: { label: t.status.PAID, icon: <FiCheckCircle /> },
  AWAITING_PAYMENT: { label: t.status.AWAITING_PAYMENT, icon: <FiClock /> },
  FAILED: { label: t.status.FAILED, icon: <FiAlertCircle /> },
  DECLINED: { label: t.status.DECLINED, icon: <FiAlertCircle /> },
  CANCELLED: { label: t.status.CANCELLED, icon: <FiAlertCircle /> },
  INQUIRY: { label: t.status.INQUIRY, icon: <FiClock /> },
  EXPIRED: { label: t.status.EXPIRED, icon: <FiAlertCircle /> },
  CLOSED: { label: t.status.CLOSED, icon: <FiCheckCircle /> },
});

const toDisplayStatus = (reservation) =>
  reservation.status === "PAID" && reservation.checked_out_at ? "CLOSED" : reservation.status;

const getPaymentStatusConfig = (t) => ({
  PAID: {
    label: t.paymentStatus.PAID.label,
    text: t.paymentStatus.PAID.text,
    className: styles.paid,
  },
  AWAITING_PAYMENT: {
    label: t.paymentStatus.AWAITING_PAYMENT.label,
    text: t.paymentStatus.AWAITING_PAYMENT.text,
    className: styles.awaiting,
  },
  FAILED: {
    label: t.paymentStatus.FAILED.label,
    text: t.paymentStatus.FAILED.text,
    className: styles.failed,
  },
  DECLINED: {
    label: t.paymentStatus.DECLINED.label,
    text: t.paymentStatus.DECLINED.text,
    className: styles.failed,
  },
  CANCELLED: {
    label: t.paymentStatus.CANCELLED.label,
    text: t.paymentStatus.CANCELLED.text,
    className: styles.failed,
  },
  INQUIRY: {
    label: t.paymentStatus.INQUIRY.label,
    text: t.paymentStatus.INQUIRY.text,
    className: styles.awaiting,
  },
  EXPIRED: {
    label: t.paymentStatus.EXPIRED.label,
    text: t.paymentStatus.EXPIRED.text,
    className: styles.failed,
  },
});

const normalizeStatus = (status) => {
  if (!status) return "";

  const normalizedStatus = String(status).toLowerCase();

  if (normalizedStatus === "inquiry") return "INQUIRY";
  if (normalizedStatus === "declined") return "DECLINED";
  if (normalizedStatus.includes("paid")) return "PAID";
  if (normalizedStatus.includes("await")) return "AWAITING_PAYMENT";
  if (normalizedStatus.includes("fail")) return "FAILED";
  if (normalizedStatus.startsWith("cancel")) return "CANCELLED";

  return String(status).toUpperCase();
};

const resolveCancellationType = (cancellationPolicy, rules = []) => {
  if (cancellationPolicy) {
    return cancellationPolicy;
  }

  const matchingRule = (rules || []).find(
    (rule) => rule?.rule?.startsWith("CancellationPolicy:") && (rule?.value === true || rule?.value === "true")
  );

  if (matchingRule?.rule) {
    return matchingRule.rule.replace("CancellationPolicy:", "").trim();
  }

  return null;
};

const getPropertiesArray = (data) => {
  if (Array.isArray(data?.response)) {
    return data.response;
  }

  if (Array.isArray(data)) {
    return data;
  }

  return [];
};

const getReservationsArray = (property) => {
  if (Array.isArray(property?.res?.response)) {
    return property.res.response;
  }

  return [];
};

const mapReservations = (data) => {
  const properties = getPropertiesArray(data);

  return properties.flatMap((property) => {
    const reservations = getReservationsArray(property);
    const propertyRules = Array.isArray(property?.rules) ? property.rules : [];

    return reservations.map((reservation) => ({
      property_id: property?.id,
      title: property?.title,
      rate: property?.rate,
      city: property?.city,
      country: property?.country,
      ...reservation,
      status: normalizeStatus(reservation?.status),
      cancellationType: resolveCancellationType(reservation?.cancellation_policy, propertyRules),
    }));
  });
};

const isOverlappingInquiry = (candidateBooking, targetBooking) => {
  if (!candidateBooking || !targetBooking) {
    return false;
  }

  return (
    candidateBooking.id !== targetBooking.id &&
    candidateBooking.status === "INQUIRY" &&
    getPropertyId(candidateBooking) === getPropertyId(targetBooking) &&
    candidateBooking.arrivaldate < targetBooking.departuredate &&
    candidateBooking.departuredate > targetBooking.arrivaldate
  );
};

const firstDefined = (...candidates) =>
  candidates.find(
    (candidate) =>
      candidate !== undefined && candidate !== null && !(typeof candidate === "string" && candidate.trim() === "")
  );

const firstNonEmptyArray = (...candidates) =>
  candidates.find((candidate) => Array.isArray(candidate) && candidate.length > 0) || [];

const isFallbackTitle = (title, propertyId) => {
  if (!title) return true;
  const t = String(title).trim();
  if (/^Property #/i.test(t)) return true;
  if (propertyId && t === String(propertyId)) return true;
  return false;
};

const normalizeStringValue = (value) => String(value || "").trim();

const resolveRefundStatus = (reservation) => {
  if (reservation.status !== "CANCELLED") {
    return null;
  }

  const hasStoredRefundStatus =
    Object.prototype.hasOwnProperty.call(reservation, "refund_status") ||
    Object.prototype.hasOwnProperty.call(reservation, "refundStatus");
  if (hasStoredRefundStatus) {
    const storedStatus = normalizeStringValue(
      firstDefined(reservation.refund_status, reservation.refundStatus)
    ).toLowerCase();
    return ["refunded", "not_refunded", "unknown"].includes(storedStatus) ? storedStatus : null;
  }

  const paymentId = normalizeStringValue(firstDefined(reservation.paymentid, reservation.paymentId));
  const refundId = normalizeStringValue(firstDefined(reservation.stripe_refund_id, reservation.stripeRefundId));
  const refundedAmount = Number(firstDefined(reservation.refunded_amount, reservation.refundedAmount, 0));
  const hasRefundEvidence =
    (paymentId && !paymentId.startsWith("FAILED")) ||
    Boolean(refundId) ||
    (Number.isFinite(refundedAmount) && refundedAmount > 0) ||
    Boolean(reservation.refund_error);

  return hasRefundEvidence ? "unknown" : null;
};

const toDisplayValue = (value, fallback = "") => {
  const normalized = normalizeStringValue(value);
  return normalized || fallback;
};

const getBookingId = (booking) =>
  normalizeStringValue(firstDefined(booking?.id, booking?.ID, booking?.bookingId, booking?.booking_id));

const getPropertyId = (booking) =>
  normalizeStringValue(firstDefined(booking?.property_id, booking?.propertyId, booking?.property?.id));

const getGuestId = (booking) =>
  normalizeStringValue(firstDefined(booking?.guestid, booking?.guestId, booking?.guest_id, booking?.GuestID));

const buildChannelLabel = (booking) => {
  if (isWebsiteBooking(booking)) {
    return WEBSITE_CHANNEL;
  }

  const rawChannel = normalizeStringValue(
    firstDefined(booking?.channel, booking?.bookingtype, booking?.bookingType, DEFAULT_CHANNEL)
  );

  if (!rawChannel) {
    return DEFAULT_CHANNEL;
  }

  const normalized = rawChannel.toLowerCase();
  if (normalized === rawChannel || rawChannel === rawChannel.toUpperCase()) {
    return rawChannel.charAt(0).toUpperCase() + rawChannel.slice(1).toLowerCase();
  }

  return rawChannel;
};

// A Channex booking was paid on the OTA, not by card through Domits (#3483).
const buildPaymentMethod = (booking) => {
  if (isChannexBooking(booking)) {
    const otaName = normalizeStringValue(booking?.booking_source);
    return `Paid via ${OTA_DISPLAY_NAMES[otaName] || otaName || "the channel"}`;
  }
  return normalizeStringValue(firstDefined(booking?.paymentMethod, booking?.payment?.method)) || DEFAULT_PAYMENT_METHOD;
};

const resolveReservationImage = ({ booking, propertyDetails }) => {
  const detailImages = firstNonEmptyArray(propertyDetails?.images, propertyDetails?.propertyImages);
  if (detailImages.length > 0) {
    return resolvePrimaryAccommodationImageUrl(detailImages, "thumb");
  }

  const bookingProperty = booking?.property_meta || booking?.property;
  const bookingPropertyImages = firstNonEmptyArray(
    bookingProperty?.photos,
    bookingProperty?.images,
    booking?.images,
    booking?.property?.images
  );
  if (bookingPropertyImages.length > 0) {
    return resolvePrimaryAccommodationImageUrl(bookingPropertyImages, "thumb");
  }

  const fallbackImage = firstDefined(
    booking?.propertyImage,
    booking?.property_image_url,
    booking?.image,
    booking?.property?.coverImage,
    booking?.property?.image
  );

  return fallbackImage ? normalizeImageUrl(fallbackImage) : placeholderImage;
};

const resolveGuestProfileImage = ({ booking, guestProfile }) => {
  const imageCandidate = normalizeStringValue(
    firstDefined(
      booking?.guestProfileImage,
      booking?.guestprofileimage,
      booking?.guestAvatar,
      booking?.guestavatar,
      booking?.guest?.profileImage,
      booking?.guest?.picture,
      guestProfile?.profileImage
    )
  );

  return imageCandidate ? normalizeImageUrl(imageCandidate) : "";
};

const toClockTime = (value) => {
  const time = normalizeStringValue(value);
  const match = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(time);
  return match ? `${match[1].padStart(2, "0")}:${match[2]}` : time;
};

const buildCheckInInstructions = ({ booking, propertyDetails }) => {
  const checkInData = propertyDetails?.checkIn || booking?.checkIn || {};
  const checkInWindow = checkInData?.checkIn || {};
  const from = toClockTime(
    firstDefined(checkInWindow?.from, checkInData?.from, booking?.checkinFrom, booking?.checkin_from)
  );
  const till = toClockTime(
    firstDefined(checkInWindow?.till, checkInData?.till, booking?.checkinTill, booking?.checkin_till)
  );

  if (from && till && from !== till) {
    return `${from} - ${till}`;
  }

  return from || till;
};

const buildCheckOutTime = (propertyDetails) => toClockTime(propertyDetails?.checkIn?.checkOut?.from);

const buildHouseRuleLabels = (propertyDetails) => {
  const parsedRules = parseHouseRules(propertyDetails?.rules || [], propertyDetails?.property || {});

  return parsedRules
    .map((ruleItem) => {
      const label = normalizeStringValue(ruleItem?.label);
      if (!label) {
        return "";
      }

      if (typeof ruleItem?.value === "boolean") {
        return ruleItem.value ? label : `No ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
      }

      const ruleValue = normalizeStringValue(ruleItem?.value);
      return ruleValue ? `${label}: ${ruleValue}` : label;
    })
    .filter(Boolean);
};

const resolveHouseRules = (booking, propertyDetails) => {
  if (propertyDetails) {
    return buildHouseRuleLabels(propertyDetails);
  }

  if (Array.isArray(booking?.houseRules)) {
    return booking.houseRules.filter(Boolean);
  }

  return [];
};

const resolveGuestContactValue = ({ bookingValue, profileValue, isGuestProfilePending }) => {
  if (bookingValue) {
    return toDisplayValue(bookingValue);
  }

  if (isGuestProfilePending) {
    return "";
  }

  return toDisplayValue(profileValue);
};

const resolveActiveCancellationPolicy = ({ booking, propertyDetails }) => {
  const bookingPolicyCandidate = normalizeStringValue(
    firstDefined(booking?.cancellationPolicy, booking?.cancellation_policy, booking?.cancellationType)
  );

  const parsedPropertyPolicy = propertyDetails?.cancellationPolicy
    ? parseCancellationPolicyString(propertyDetails.cancellationPolicy)
    : parseCancellationPolicy(propertyDetails?.rules || []);

  const parsedBookingPolicy = bookingPolicyCandidate ? parseCancellationPolicyString(bookingPolicyCandidate) : null;

  const activePolicy = parsedBookingPolicy || parsedPropertyPolicy;

  return {
    type: normalizeStringValue(activePolicy?.type),
    summary: normalizeStringValue(activePolicy?.summary),
  };
};

const fetchHostPropertyDetails = async (propertyId, token) => {
  if (!propertyId || !token) {
    return null;
  }

  const response = await fetch(`${PROPERTY_API_BASE}/hostDashboard/single?property=${encodeURIComponent(propertyId)}`, {
    method: "GET",
    headers: {
      Authorization: token,
    },
  });

  if (!response.ok) {
    throw new Error(`Could not load listing details (${response.status}).`);
  }

  return response.json();
};

const resolvePropertyLocation = (propertyDetails, bookingProperty, booking) => {
  const location =
    propertyDetails?.location ||
    propertyDetails?.propertyLocation ||
    bookingProperty?.location ||
    booking?.propertyLocation ||
    {};

  return {
    city: normalizeStringValue(firstDefined(location?.city, bookingProperty?.city, booking?.city)),
    country: normalizeStringValue(firstDefined(location?.country, bookingProperty?.country, booking?.country)),
  };
};

const resolvePropertyTitle = (propertyDetails, bookingProperty, booking) =>
  normalizeStringValue(
    firstDefined(
      propertyDetails?.property?.title,
      propertyDetails?.title,
      bookingProperty?.title,
      booking?.title,
      booking?.Title
    )
  );

const buildReservationDetailsModel = ({ booking, propertyDetails, guestProfile }) => {
  const propertyId = getPropertyId(booking);
  const guestId = getGuestId(booking);
  const reservationId = normalizeStringValue(
    firstDefined(booking?.reservationId, booking?.bookingId, booking?.booking_id, booking?.id, booking?.ID)
  );
  const bookingProperty = booking?.property_meta || booking?.property;
  const locationData = resolvePropertyLocation(propertyDetails, bookingProperty, booking);
  const cancellationPolicy = resolveActiveCancellationPolicy({
    booking,
    propertyDetails,
  });
  const bookingGuestEmail = firstDefined(booking?.guestemail, booking?.guestEmail, booking?.guest_email);
  const bookingGuestPhone = firstDefined(booking?.guestphone, booking?.guestPhone);
  const isGuestProfilePending = guestProfile === null;

  return {
    ...booking,
    propertyId,
    guestId,
    channel: buildChannelLabel(booking),
    status: normalizeStatus(booking?.status),
    title: resolvePropertyTitle(propertyDetails, bookingProperty, booking),
    city: locationData.city,
    country: locationData.country,
    image: resolveReservationImage({ booking, propertyDetails }),
    arrivaldate: firstDefined(booking?.arrivaldate, booking?.arrivalDate),
    departuredate: firstDefined(booking?.departuredate, booking?.departureDate),
    bookedOn: firstDefined(booking?.bookedOn, booking?.createdAt, booking?.createdat),
    cancelledAt: firstDefined(booking?.cancelledAt, booking?.cancelled_at),
    guests: firstDefined(booking?.guests, booking?.guestCount, 0),
    guestname: normalizeStringValue(firstDefined(booking?.guestname, booking?.guestName, guestProfile?.givenName)),
    guestProfileImage: resolveGuestProfileImage({ booking, guestProfile }),
    guestemail: resolveGuestContactValue({
      bookingValue: bookingGuestEmail,
      profileValue: firstDefined(guestProfile?.email),
      isGuestProfilePending,
    }),
    guestphone: resolveGuestContactValue({
      bookingValue: bookingGuestPhone,
      profileValue: firstDefined(guestProfile?.phoneNumber),
      isGuestProfilePending,
    }),
    specialRequest: normalizeStringValue(firstDefined(booking?.specialRequest, booking?.special_request)),
    pricePerNight:
      Number(
        firstDefined(
          booking?.pricePerNight,
          booking?.rate,
          propertyDetails?.pricing?.roomRate,
          propertyDetails?.pricing?.roomrate,
          0
        )
      ) || 0,
    hasNightlyRate:
      firstDefined(
        booking?.pricePerNight,
        booking?.rate,
        propertyDetails?.pricing?.roomRate,
        propertyDetails?.pricing?.roomrate
      ) !== undefined,
    cleaningFee: Number(firstDefined(booking?.cleaningFee, propertyDetails?.pricing?.cleaning, 0)) || 0,
    paymentMethod: buildPaymentMethod(booking),
    isChannelBooking: isChannexBooking(booking),
    channelTotal: resolveChannexBookingTotal(booking) ?? resolveWebsiteBookingTotal(booking),
    last4: normalizeStringValue(firstDefined(booking?.last4, booking?.payment?.last4)) || DEFAULT_LAST4,
    reservationId,
    confirmationCode: normalizeStringValue(booking?.public_booking_ref) || reservationId.slice(0, 6),
    checkinInstructions: buildCheckInInstructions({ booking, propertyDetails }),
    checkoutTime: buildCheckOutTime(propertyDetails),
    houseRules: resolveHouseRules(booking, propertyDetails),
    cancellationPolicy: cancellationPolicy.summary,
    cancellationType: cancellationPolicy.type,
  };
};

const EMPTY_RESERVATION_DETAILS = Object.freeze({
  propertyId: "",
  guestId: "",
  title: "",
  channel: "",
  status: "",
  image: placeholderImage,
  city: "",
  country: "",
  arrivaldate: "",
  departuredate: "",
  bookedOn: "",
  cancelledAt: null,
  guests: 0,
  guestname: "",
  guestProfileImage: "",
  guestemail: "",
  guestphone: "",
  specialRequest: "",
  pricePerNight: 0,
  cleaningFee: 0,
  paymentMethod: DEFAULT_PAYMENT_METHOD,
  isChannelBooking: false,
  channelTotal: null,
  last4: DEFAULT_LAST4,
  reservationId: "",
  confirmationCode: "",
  checkinInstructions: "",
  checkoutTime: "",
  houseRules: [],
  cancellationPolicy: "",
  cancellationType: "",
});

const formatShortDate = (dateValue) => {
  if (!dateValue) return "";

  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
};

const getRuleIcon = (rule) => {
  if (!rule) return <FiHome />;

  const normalizedRule = String(rule).toLowerCase();
  if (normalizedRule.includes("smoking")) return <MdOutlineSmokeFree />;
  if (normalizedRule.includes("parties")) return <FiUsers />;

  return <FiHome />;
};

const calculateReservationNights = (arrivalDate, departureDate) =>
  Math.max(0, Math.round((new Date(departureDate) - new Date(arrivalDate)) / (1000 * 60 * 60 * 24)));

const buildMaskedPaymentMethodLabel = (reservation) => {
  if (reservation.last4 && reservation.last4 !== DEFAULT_LAST4) {
    return `**** ${reservation.last4} ${reservation.paymentMethod}`;
  }

  return reservation.paymentMethod;
};

const buildCountLabel = (count, singular, plural) => {
  const normalizedCount = Number(count || 0);
  const label = normalizedCount === 1 ? singular : plural;
  return `${normalizedCount} ${label}`;
};

const formatTemplate = (template, values) =>
  Object.entries(values).reduce(
    (currentText, [key, value]) => currentText.replaceAll(`{${key}}`, String(value)),
    String(template || "")
  );

const hasDisplayValue = (value) => normalizeStringValue(value) !== "";

const buildStayTimeLines = (reservation, t) =>
  [
    hasDisplayValue(reservation.checkinInstructions) ? `${t.labels.checkIn}: ${reservation.checkinInstructions}` : "",
    hasDisplayValue(reservation.checkoutTime)
      ? `${t.labels.checkOut}: ${t.labels.checkOutBy} ${reservation.checkoutTime}`
      : "",
  ].filter(Boolean);

const buildLoadingAwareText = (value, isLoading, loadingValue, emptyValue) => {
  if (hasDisplayValue(value)) {
    return value;
  }

  return isLoading ? loadingValue : emptyValue;
};

const buildLocationLabel = (reservation, isShellLoading, t) =>
  [reservation.city, reservation.country].filter(Boolean).join(", ") ||
  (isShellLoading ? t.labels.loadingLocation : t.labels.locationUnavailable);

const buildBookedOnText = (bookedOn, isShellLoading, t) => {
  const value = buildLoadingAwareText(
    formatShortDate(bookedOn),
    isShellLoading,
    t.labels.loadingValue,
    t.labels.unavailable
  );

  return `${t.labels.bookedOn} ${value}`;
};

const hasPaymentDetails = (reservation) => Boolean(reservation.status) && !UNPAID_STATUSES.has(reservation.status);

// Next to "Reservation cancelled" the date must be the cancel date. Cancellations from
// before the cancel time was stored have none; the booking date there would be wrong (#3585).
const resolvePaymentDate = (reservation) => {
  if (reservation.status === "CANCELLED") {
    return reservation.cancelledAt;
  }

  return hasPaymentDetails(reservation) && !isWebsiteBooking(reservation) ? reservation.bookedOn : null;
};
const resolvePaymentDateLabel = (reservation, t) =>
  reservation.status === "CANCELLED" ? t.labels.cancelledOn : t.labels.paymentDate;

const buildPaymentDateText = (reservation, isShellLoading, t) => {
  if (reservation.status !== "PAID" || isWebsiteBooking(reservation)) {
    return formatShortDate(resolvePaymentDate(reservation));
  }

  return buildLoadingAwareText(
    formatShortDate(reservation.bookedOn),
    isShellLoading,
    t.labels.loadingValue,
    t.labels.unavailable
  );
};

const hasPriceBreakdown = (reservation) => (reservation.channelTotal ?? null) === null && reservation.hasNightlyRate;

const resolveReservationTotal = (reservation, nights) =>
  reservation.channelTotal ??
  (reservation.hasNightlyRate ? reservation.pricePerNight * nights + reservation.cleaningFee : null);

const buildReservationViewModel = ({ reservation, isShellLoading, t }) => {
  const statusConfig = getStatusConfig(t);
  const paymentStatusConfig = getPaymentStatusConfig(t);
  const nights = calculateReservationNights(reservation.arrivaldate, reservation.departuredate);
  const total = resolveReservationTotal(reservation, nights);
  const statusMeta = statusConfig[toDisplayStatus(reservation)] || {
    label: isShellLoading ? t.loading.status : t.empty.reservation,
    icon: null,
  };
  const basePaymentMeta = paymentStatusConfig[reservation.status] || {
    label: isShellLoading ? t.loading.payment : t.headings.payment,
    text: isShellLoading ? t.loading.paymentStatus : t.empty.paymentStatusUnavailable,
    className: "",
  };
  const isPaidOnChannel = reservation.isChannelBooking && reservation.status === "PAID";
  const paymentMeta = isPaidOnChannel
    ? { ...basePaymentMeta, text: t.labels.collectedByChannel }
    : basePaymentMeta;
  const refundStatus = resolveRefundStatus(reservation);
  const refundStatusText = refundStatus ? t.refundStatus[refundStatus] : null;
  const title = hasDisplayValue(reservation.title) ? reservation.title : t.pageTitle;
  const guestName = hasDisplayValue(reservation.guestname) ? reservation.guestname : t.labels.guestFallbackName;

  return {
    title,
    guestName,
    nights,
    total,
    totalLabel: t.labels[TOTAL_LABEL_KEYS[reservation.status] || "total"],
    statusMeta,
    paymentMeta,
    refundStatusText,
    channelText: reservation.channel || DEFAULT_CHANNEL,
    locationLabel: buildLocationLabel(reservation, isShellLoading, t),
    arrivalLabel: buildLoadingAwareText(
      formatShortDate(reservation.arrivaldate),
      isShellLoading,
      t.labels.loadingValue,
      t.labels.unavailable
    ),
    departureLabel: buildLoadingAwareText(
      formatShortDate(reservation.departuredate),
      isShellLoading,
      t.labels.loadingValue,
      t.labels.unavailable
    ),
    bookedOnText: buildBookedOnText(reservation.bookedOn, isShellLoading, t),
    paymentDateText: buildPaymentDateText(reservation, isShellLoading, t),
    paymentMethodLabel: hasPaymentDetails(reservation) ? buildMaskedPaymentMethodLabel(reservation) : "",
    reservationIdText: buildLoadingAwareText(
      reservation.reservationId,
      isShellLoading,
      t.labels.loadingValue,
      t.labels.unavailable
    ),
    confirmationText: buildLoadingAwareText(
      reservation.confirmationCode,
      isShellLoading,
      t.labels.loadingValue,
      t.labels.unavailable
    ),
    nightCountText: isShellLoading ? t.labels.loadingValue : buildCountLabel(nights, t.labels.night, t.labels.nights),
    guestCountText: isShellLoading
      ? t.labels.loadingValue
      : buildCountLabel(reservation.guests, t.labels.guest, t.labels.guests),
    showsGuestPhone: !isWebsiteBooking(reservation) || hasDisplayValue(reservation.guestphone),
  };
};

const buildCalendarContext = (reservation) => {
  const propertyId = normalizeStringValue(reservation?.propertyId || reservation?.property_id);

  return {
    bookingId: getBookingId(reservation),
    propertyId,
    arrivalDate: firstDefined(reservation?.arrivaldate, reservation?.arrivalDate),
    departureDate: firstDefined(reservation?.departuredate, reservation?.departureDate),
  };
};

const buildMessageContext = (reservation) => ({
  contactId: normalizeStringValue(reservation?.guestId || reservation?.guestid) || null,
  contactName: reservation?.guestname || null,
  propertyId: normalizeStringValue(reservation?.propertyId || reservation?.property_id) || null,
  propertyTitle: reservation?.title || null,
  accoImage: reservation?.image || null,
  platform: "DOMITS",
});

const buildReservationReceiptPayload = (reservation, t) => {
  const nights = calculateReservationNights(reservation.arrivaldate, reservation.departuredate);
  const refundStatus = resolveRefundStatus(reservation);
  const total = resolveReservationTotal(reservation, nights);
  const isPaidOnChannel = reservation.isChannelBooking && reservation.status === "PAID";

  return {
    bookingId: getBookingId(reservation),
    reservationId: reservation.reservationId || "unavailable",
    confirmationCode: reservation.confirmationCode || "unavailable",
    statusLabel: RECEIPT_STATUS_LABELS[toDisplayStatus(reservation)] || "Reservation",
    channel: reservation.channel || DEFAULT_CHANNEL,
    bookedOn: reservation.bookedOn,
    title: reservation.title || "Listing",
    propertyId: reservation.propertyId || reservation.property_id,
    locationLabel: [reservation.city, reservation.country].filter(Boolean).join(", ") || "Location unavailable",
    arrivalDate: reservation.arrivaldate,
    departureDate: reservation.departuredate,
    guestCountLabel: buildCountLabel(reservation.guests, "guest", "guests"),
    checkinInstructions: buildStayTimeLines(reservation, t).join(", ") || "No check-in instructions",
    guestName: reservation.guestname || "Guest",
    guestEmail: reservation.guestemail || "unavailable",
    guestPhone: reservation.guestphone || "unavailable",
    specialRequest: reservation.specialRequest || "None",
    pricePerNight: reservation.pricePerNight,
    nights,
    cleaningFee: reservation.cleaningFee,
    total,
    // The code of the total, so the receipt does not print a booking paid in pounds as euros (#3583).
    currency: bookingCurrencyCode(reservation),
    // The OTA sends only its total; a Domits nightly rate next to it would not add up.
    showPriceBreakdown: hasPriceBreakdown(reservation),
    paymentStatusLabel: isPaidOnChannel
      ? CHANNEL_PAYMENT_STATUS_TEXT
      : RECEIPT_PAYMENT_STATUS_LABELS[reservation.status] || "Payment status unavailable",
    paymentDate: resolvePaymentDate(reservation),
    paymentDateLabel: resolvePaymentDateLabel(reservation, t),
    refundStatusLabel: refundStatus ? t.refundStatus.label : null,
    refundStatusText: refundStatus ? t.refundStatus[refundStatus] : null,
    paymentMethod: hasPaymentDetails(reservation) ? buildMaskedPaymentMethodLabel(reservation) : null,
    cancellationType: reservation.cancellationType || "Not specified",
    cancellationPolicy: reservation.cancellationPolicy || "No cancellation policy selected.",
    houseRules: reservation.houseRules?.length > 0 ? reservation.houseRules : ["No house rules specified"],
  };
};

const reservationTranslationShape = PropTypes.shape({
  refundStatus: PropTypes.shape({
    label: PropTypes.string.isRequired,
    refunded: PropTypes.string.isRequired,
    not_refunded: PropTypes.string.isRequired,
    unknown: PropTypes.string.isRequired,
  }).isRequired,
  buttons: PropTypes.shape({
    back: PropTypes.string.isRequired,
    messageGuest: PropTypes.string.isRequired,
    viewInCalendar: PropTypes.string.isRequired,
    downloadReceipt: PropTypes.string.isRequired,
    preparingReceipt: PropTypes.string.isRequired,
  }).isRequired,
  headings: PropTypes.shape({
    property: PropTypes.string.isRequired,
    guest: PropTypes.string.isRequired,
    payment: PropTypes.string.isRequired,
    reservationInfo: PropTypes.string.isRequired,
    actions: PropTypes.string.isRequired,
    checkInInstructions: PropTypes.string.isRequired,
    houseRules: PropTypes.string.isRequired,
    cancellationPolicy: PropTypes.string.isRequired,
    specialRequest: PropTypes.string.isRequired,
  }).isRequired,
  labels: PropTypes.shape({
    bookedVia: PropTypes.string.isRequired,
    collectedByChannel: PropTypes.string.isRequired,
    checkIn: PropTypes.string.isRequired,
    checkOut: PropTypes.string.isRequired,
    checkOutBy: PropTypes.string.isRequired,
    bookedOn: PropTypes.string.isRequired,
    paymentDate: PropTypes.string.isRequired,
    cancelledOn: PropTypes.string.isRequired,
    reservationId: PropTypes.string.isRequired,
    confirmation: PropTypes.string.isRequired,
    cleaningFee: PropTypes.string.isRequired,
    total: PropTypes.string.isRequired,
    totalPaid: PropTypes.string.isRequired,
    totalToPay: PropTypes.string.isRequired,
    method: PropTypes.string.isRequired,
    propertyImageAlt: PropTypes.string.isRequired,
    guestFallbackName: PropTypes.string.isRequired,
    loadingValue: PropTypes.string.isRequired,
    unavailable: PropTypes.string.isRequired,
    none: PropTypes.string.isRequired,
    locationUnavailable: PropTypes.string.isRequired,
    loadingLocation: PropTypes.string.isRequired,
    night: PropTypes.string.isRequired,
    nights: PropTypes.string.isRequired,
    guest: PropTypes.string.isRequired,
    guests: PropTypes.string.isRequired,
  }).isRequired,
  loading: PropTypes.shape({
    status: PropTypes.string.isRequired,
    summary: PropTypes.string.isRequired,
    reservationDetails: PropTypes.string.isRequired,
    guestEmail: PropTypes.string.isRequired,
    guestPhone: PropTypes.string.isRequired,
    checkInInstructions: PropTypes.string.isRequired,
    houseRules: PropTypes.string.isRequired,
    cancellationPolicy: PropTypes.string.isRequired,
    payment: PropTypes.string.isRequired,
    paymentStatus: PropTypes.string.isRequired,
    amount: PropTypes.string.isRequired,
  }).isRequired,
  empty: PropTypes.shape({
    noCheckInInstructions: PropTypes.string.isRequired,
    noHouseRulesSpecified: PropTypes.string.isRequired,
    noCancellationPolicySelected: PropTypes.string.isRequired,
    paymentStatusUnavailable: PropTypes.string.isRequired,
    reservation: PropTypes.string.isRequired,
  }).isRequired,
  requestActions: PropTypes.shape({
    title: PropTypes.string.isRequired,
    subtitle: PropTypes.string.isRequired,
    accept: PropTypes.string.isRequired,
    decline: PropTypes.string.isRequired,
    confirmAcceptTitle: PropTypes.string.isRequired,
    confirmAcceptNoOverlap: PropTypes.string.isRequired,
    confirmAcceptWithOverlap: PropTypes.string.isRequired,
    confirmDeclineTitle: PropTypes.string.isRequired,
    confirmDeclineMessage: PropTypes.string.isRequired,
    accepted: PropTypes.string.isRequired,
    acceptedWithOverlap: PropTypes.string.isRequired,
    declined: PropTypes.string.isRequired,
    updateFailed: PropTypes.string.isRequired,
    cancel: PropTypes.string.isRequired,
  }).isRequired,
  checkOutAction: PropTypes.shape({
    title: PropTypes.string.isRequired,
    subtitle: PropTypes.string.isRequired,
    button: PropTypes.string.isRequired,
    checkingOut: PropTypes.string.isRequired,
    confirmMessage: PropTypes.string.isRequired,
    success: PropTypes.string.isRequired,
    failed: PropTypes.string.isRequired,
  }).isRequired,
});

const reservationShape = PropTypes.shape({
  image: PropTypes.string,
  checkinInstructions: PropTypes.string,
  checkoutTime: PropTypes.string,
  houseRules: PropTypes.arrayOf(PropTypes.string),
  cancellationType: PropTypes.string,
  cancellationPolicy: PropTypes.string,
  guestProfileImage: PropTypes.string,
  guestemail: PropTypes.string,
  guestphone: PropTypes.string,
  specialRequest: PropTypes.string,
  pricePerNight: PropTypes.number,
  hasNightlyRate: PropTypes.bool,
  cleaningFee: PropTypes.number,
  status: PropTypes.string,
  reservationId: PropTypes.string,
  confirmationCode: PropTypes.string,
  refund_status: PropTypes.string,
  checked_out_at: PropTypes.number,
});

const viewModelShape = PropTypes.shape({
  title: PropTypes.string.isRequired,
  locationLabel: PropTypes.string.isRequired,
  arrivalLabel: PropTypes.string.isRequired,
  departureLabel: PropTypes.string.isRequired,
  nights: PropTypes.number.isRequired,
  nightCountText: PropTypes.string.isRequired,
  guestCountText: PropTypes.string.isRequired,
  showsGuestPhone: PropTypes.bool,
  bookedOnText: PropTypes.string.isRequired,
  paymentDateText: PropTypes.string.isRequired,
  refundStatusText: PropTypes.string,
  paymentMethodLabel: PropTypes.string.isRequired,
  reservationIdText: PropTypes.string.isRequired,
  confirmationText: PropTypes.string.isRequired,
  guestName: PropTypes.string.isRequired,
  total: PropTypes.number,
  totalLabel: PropTypes.string.isRequired,
  channelText: PropTypes.string.isRequired,
  statusMeta: PropTypes.shape({
    icon: PropTypes.node,
    label: PropTypes.string.isRequired,
  }).isRequired,
  paymentMeta: PropTypes.shape({
    label: PropTypes.string.isRequired,
    text: PropTypes.string.isRequired,
    className: PropTypes.string,
  }).isRequired,
});

const findReservationBooking = async ({ reservationId, initialBooking, authToken }) => {
  if (!authToken && initialBooking) {
    return initialBooking;
  }

  if (!authToken) {
    throw new Error("Could not load reservation without an active host session.");
  }

  const reservationData = await getReservationsFromToken(authToken);
  const booking = mapReservations(reservationData).find(
    (candidateBooking) => getBookingId(candidateBooking) === normalizeStringValue(reservationId)
  );

  if (!booking) {
    throw new Error("Reservation not found.");
  }

  return booking;
};

const loadReservationEnrichment = async ({ authToken, propertyId, guestId }) => {
  const [propertyDetailsResult, guestProfileResult] = await Promise.allSettled([
    authToken && propertyId ? fetchHostPropertyDetails(propertyId, authToken) : Promise.resolve(null),
    guestId ? fetchUserProfileById(guestId) : Promise.resolve(getEmptyUserProfile(guestId)),
  ]);

  return {
    propertyDetails: propertyDetailsResult.status === "fulfilled" ? propertyDetailsResult.value : null,
    guestProfile: guestProfileResult.status === "fulfilled" ? guestProfileResult.value : getEmptyUserProfile(guestId),
  };
};

const checkPropertyImageAvailability = (booking) => {
  return (
    firstNonEmptyArray(
      booking?.photos,
      booking?.images,
      booking?.media,
      booking?.gallery,
      booking?.property?.images,
      booking?.property?.photos
    ).length > 0 ||
    Boolean(booking?.property_image_url) ||
    Boolean(booking?.propertyImage)
  );
};

const shouldEnrichWithSummary = (booking, propertyId) => {
  const hasImages = checkPropertyImageAvailability(booking);
  return Boolean(
    propertyId && (isFallbackTitle(booking?.title, propertyId) || !booking?.city || !hasImages)
  );
};

const enrichBookingWithSummary = (booking, summary, propertyId) => {
  const enrichedBooking = { ...booking };

  if (summary.imageUrl) {
    enrichedBooking.property_image_url = booking.property_image_url || summary.imageUrl;
  }

  if (summary.title && isFallbackTitle(booking.title, propertyId)) {
    enrichedBooking.title = summary.title;
  }

  if ((!booking.city || String(booking.city).toLowerCase().includes("unknown")) && (summary.city || summary.country)) {
    enrichedBooking.city = booking.city || summary.city || "";
    enrichedBooking.country = booking.country || summary.country || "";
  }

  return enrichedBooking;
};

const attemptBookingEnrichment = async (booking) => {
  try {
    const propertyIdForSummary = getPropertyId(booking);
    const needSummary = shouldEnrichWithSummary(booking, propertyIdForSummary);

    if (needSummary) {
      const summaries = await fetchPropertySummaries([propertyIdForSummary]);
      const summary = summaries[propertyIdForSummary];
      if (summary) {
        return enrichBookingWithSummary(booking, summary, propertyIdForSummary);
      }
    }
  } catch (summaryErr) {
    console.warn("Failed to fetch property summary for reservation details:", summaryErr);
  }
  return booking;
};

const useReservationDetailsData = (reservationId, initialBooking) => {
  const [reservationData, setReservationData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadReservation = async () => {
      setLoading(true);
      setError(false);
      setReservationData(null);

      try {
        const authToken = getAccessToken();
        let booking = await findReservationBooking({
          reservationId,
          initialBooking,
          authToken,
        });

        const propertyId = getPropertyId(booking);
        const guestId = getGuestId(booking);
        const baseReservationModel = buildReservationDetailsModel({
          booking,
          propertyDetails: null,
          guestProfile: null,
        });

        if (isMounted) {
          setReservationData(baseReservationModel);
        }

        const { propertyDetails, guestProfile } = await loadReservationEnrichment({
          authToken,
          propertyId,
          guestId,
        });

        if (!propertyDetails && !isWebsiteBooking(booking)) {
          booking = await attemptBookingEnrichment(booking);
        }

        if (!isMounted) {
          return;
        }

        setReservationData(
          buildReservationDetailsModel({
            booking,
            propertyDetails,
            guestProfile,
          })
        );
      } catch (loadError) {
        console.error("Failed to load reservation details:", loadError);

        if (!isMounted) {
          return;
        }

        setReservationData(null);
        setError(true);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void loadReservation();

    return () => {
      isMounted = false;
    };
  }, [initialBooking, reservationId]);

  return {
    reservationData,
    setReservationData,
    loading,
    error,
  };
};

const InlineLoader = ({ message }) => <PulseBarsLoader inline message={message} className={styles.inlineLoader} />;

InlineLoader.propTypes = {
  message: PropTypes.string.isRequired,
};

const InlineTextOrLoader = ({ value, isLoading, loadingMessage, emptyText }) => {
  if (hasDisplayValue(value)) {
    return value;
  }

  if (isLoading) {
    return <InlineLoader message={loadingMessage} />;
  }

  return emptyText;
};

InlineTextOrLoader.propTypes = {
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
  isLoading: PropTypes.bool.isRequired,
  loadingMessage: PropTypes.string.isRequired,
  emptyText: PropTypes.oneOfType([PropTypes.string, PropTypes.node]).isRequired,
};

const PropertyCheckInSummary = ({ reservation, isLoading, t }) => {
  const stayTimeLines = buildStayTimeLines(reservation, t);
  if (stayTimeLines.length > 0) {
    return stayTimeLines.map((line) => <p key={line}>{line}</p>);
  }

  if (isLoading) {
    return <InlineLoader message={t.loading.reservationDetails} />;
  }

  return null;
};

PropertyCheckInSummary.propTypes = {
  reservation: reservationShape.isRequired,
  isLoading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const GuestContactLine = ({ icon, value, isLoading, loadingMessage, emptyText }) => (
  <div className={styles.guestLine}>
    {icon}{" "}
    <InlineTextOrLoader value={value} isLoading={isLoading} loadingMessage={loadingMessage} emptyText={emptyText} />
  </div>
);

GuestContactLine.propTypes = {
  icon: PropTypes.node.isRequired,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.node]),
  isLoading: PropTypes.bool.isRequired,
  loadingMessage: PropTypes.string.isRequired,
  emptyText: PropTypes.oneOfType([PropTypes.string, PropTypes.node]).isRequired,
};

const HouseRulesContent = ({ houseRules, isLoading, t }) => {
  if (houseRules.length > 0) {
    return houseRules.map((rule) => (
      <div key={rule} className={styles.guestLine}>
        {getRuleIcon(rule)} {rule}
      </div>
    ));
  }

  if (isLoading) {
    return <InlineLoader message={t.loading.houseRules} />;
  }

  return (
    <div className={styles.guestLine}>
      <FiHome /> {t.empty.noHouseRulesSpecified}
    </div>
  );
};

HouseRulesContent.propTypes = {
  houseRules: PropTypes.arrayOf(PropTypes.string).isRequired,
  isLoading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const CancellationPolicyContent = ({ cancellationType, cancellationPolicy, isLoading, t }) => (
  <>
    {hasDisplayValue(cancellationType) ? <span className={styles.policyTag}>{cancellationType}</span> : null}
    <div className={styles.grayBox}>
      <InlineTextOrLoader
        value={cancellationPolicy}
        isLoading={isLoading}
        loadingMessage={t.loading.cancellationPolicy}
        emptyText={t.empty.noCancellationPolicySelected}
      />
    </div>
  </>
);

CancellationPolicyContent.propTypes = {
  cancellationType: PropTypes.string,
  cancellationPolicy: PropTypes.string,
  isLoading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const PropertyCard = ({ reservation, viewModel, loading, t }) => (
  <div className={styles.card}>
    <div className={styles.blockHeader}>
      <span>{t.headings.property}</span>
    </div>

    <div className={styles.property}>
      <img
        src={reservation.image || placeholderImage}
        className={styles.image}
        alt={viewModel.title || t.labels.propertyImageAlt}
        onError={(event) => {
          event.currentTarget.src = placeholderImage;
        }}
      />

      <div className={styles.propertyDetails}>
        <h4>{viewModel.title}</h4>

        <p className={styles.location}>
          <FiMapPin /> {viewModel.locationLabel}
        </p>

        <p className={styles.dates}>
          {viewModel.arrivalLabel} {"\u2192"} {viewModel.departureLabel}
        </p>

        <PropertyCheckInSummary reservation={reservation} isLoading={loading} t={t} />

        <div className={styles.metaLine}>
          <span>{viewModel.nightCountText}</span>
          <span>{viewModel.guestCountText}</span>
        </div>

        <p className={styles.bookingDate}>{viewModel.bookedOnText}</p>
      </div>
    </div>

    <div className={styles.reservationMeta}>
      <span>
        {t.labels.reservationId}: {viewModel.reservationIdText}
      </span>
      <span>
        {t.labels.confirmation}: {viewModel.confirmationText}
      </span>
    </div>
  </div>
);

PropertyCard.propTypes = {
  reservation: reservationShape.isRequired,
  viewModel: viewModelShape.isRequired,
  loading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const GuestCard = ({ reservation, viewModel, loading, hasReservationData, t, onMessageGuest }) => (
  <div className={styles.card}>
    <div className={styles.cardHeader}>
      <div className={styles.blockHeader}>
        <span>{t.headings.guest}</span>
      </div>

      <button className={styles.secondaryBtnGuest} onClick={onMessageGuest} disabled={!hasReservationData}>
        <FiMessageCircle /> {t.buttons.messageGuest}
      </button>
    </div>

    <div className={styles.guestRow}>
      <div className={styles.avatarWrap}>
        <div className={styles.avatar}>{viewModel.guestName.charAt(0).toUpperCase()}</div>
        {reservation.guestProfileImage ? (
          <img
            src={reservation.guestProfileImage}
            alt={viewModel.guestName}
            className={styles.avatarImage}
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        ) : null}
      </div>

      <div className={styles.guestInfo}>
        <strong>{viewModel.guestName}</strong>

        <GuestContactLine
          icon={<FiMail />}
          value={reservation.guestemail}
          isLoading={loading}
          loadingMessage={t.loading.guestEmail}
          emptyText={t.labels.unavailable}
        />

        {viewModel.showsGuestPhone ? (
          <GuestContactLine
            icon={<FiPhone />}
            value={reservation.guestphone}
            isLoading={loading}
            loadingMessage={t.loading.guestPhone}
            emptyText={t.labels.unavailable}
          />
        ) : null}
      </div>

      {hasDisplayValue(reservation.specialRequest) ? (
        <div className={styles.request}>
          <strong>{t.headings.specialRequest}</strong>
          <span>{reservation.specialRequest}</span>
        </div>
      ) : null}
    </div>
  </div>
);

GuestCard.propTypes = {
  reservation: reservationShape.isRequired,
  viewModel: viewModelShape.isRequired,
  loading: PropTypes.bool.isRequired,
  hasReservationData: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
  onMessageGuest: PropTypes.func.isRequired,
};

const PaymentAmounts = ({ reservation, viewModel, isLoading, t }) => {
  if (isLoading) {
    return <InlineLoader message={t.loading.amount} />;
  }

  return (
    <>
      {hasPriceBreakdown(reservation) ? (
        <>
          <div className={styles.row}>
            <span>
              {formatBookingAmount(reservation, reservation.pricePerNight)} x {viewModel.nightCountText}
            </span>
            <span>{formatBookingAmount(reservation, reservation.pricePerNight * viewModel.nights)}</span>
          </div>

          <div className={styles.row}>
            <span>{t.labels.cleaningFee}</span>
            <span>{formatBookingAmount(reservation, reservation.cleaningFee)}</span>
          </div>

          <div className={styles.divider}></div>
        </>
      ) : null}

      <div className={`${styles.row} ${styles.total}`}>
        <span>{viewModel.totalLabel}</span>
        <span>{formatBookingAmount(reservation, viewModel.total)}</span>
      </div>
    </>
  );
};

PaymentAmounts.propTypes = {
  reservation: reservationShape.isRequired,
  viewModel: viewModelShape.isRequired,
  isLoading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const PaymentCard = ({ reservation, viewModel, isLoading, t }) => (
  <div className={styles.card}>
    <div className={styles.blockHeader}>
      <span>{t.headings.payment}</span>
    </div>

    <div className={styles.paymentWrapper}>
      <div className={styles.payment}>
        <PaymentAmounts reservation={reservation} viewModel={viewModel} isLoading={isLoading} t={t} />
      </div>

      <div className={`${styles.paymentBox} ${PAYMENT_BOX_CLASS[reservation.status] || ""}`}>
        <div className={styles.paymentHeader}>
          <FiCheckCircle />
          <span>{viewModel.paymentMeta.label}</span>
        </div>

        <div className={styles.paymentStatus}>
          <span className={viewModel.paymentMeta.className}>{viewModel.paymentMeta.text}</span>
          <span className={styles.date}>{viewModel.paymentDateText}</span>
        </div>

        {viewModel.refundStatusText ? (
          <div className={styles.paymentStatus}>
            <span>{t.refundStatus.label}</span>
            <span className={styles.date}>{viewModel.refundStatusText}</span>
          </div>
        ) : null}

        {viewModel.paymentMethodLabel ? (
          <div className={styles.paymentMethod}>
            <span className={viewModel.paymentMeta.className}>{t.labels.method}</span>
            <span className={styles.date}>{viewModel.paymentMethodLabel}</span>
          </div>
        ) : null}
      </div>
    </div>
  </div>
);

PaymentCard.propTypes = {
  reservation: reservationShape.isRequired,
  viewModel: viewModelShape.isRequired,
  isLoading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const RequestActionsCard = ({ isBusy, onAccept, onDecline, t }) => (
  <div className={`${styles.card} ${styles.requestActionsCard}`}>
    <div className={styles.blockHeader}>
      <span>{t.requestActions.title}</span>
    </div>

    <p className={styles.requestActionsSubtitle}>{t.requestActions.subtitle}</p>

    <div className={styles.requestActionsGrid}>
      <button
        className={`${styles.requestActionButton} ${styles.requestActionAccept}`}
        onClick={onAccept}
        disabled={isBusy}>
        {t.requestActions.accept}
      </button>

      <button
        className={`${styles.requestActionButton} ${styles.requestActionDecline}`}
        onClick={onDecline}
        disabled={isBusy}>
        {t.requestActions.decline}
      </button>
    </div>
  </div>
);

RequestActionsCard.propTypes = {
  isBusy: PropTypes.bool.isRequired,
  onAccept: PropTypes.func.isRequired,
  onDecline: PropTypes.func.isRequired,
  t: reservationTranslationShape.isRequired,
};

const CheckOutActionCard = ({ isBusy, onCheckOut, t }) => (
  <div className={`${styles.card} ${styles.requestActionsCard}`}>
    <div className={styles.blockHeader}>
      <span>{t.checkOutAction.title}</span>
    </div>

    <p className={styles.requestActionsSubtitle}>{t.checkOutAction.subtitle}</p>

    <div className={styles.requestActionsGrid}>
      <button
        className={`${styles.requestActionButton} ${styles.requestActionAccept}`}
        onClick={onCheckOut}
        disabled={isBusy}>
        {isBusy ? t.checkOutAction.checkingOut : t.checkOutAction.button}
      </button>
    </div>
  </div>
);

CheckOutActionCard.propTypes = {
  isBusy: PropTypes.bool.isRequired,
  onCheckOut: PropTypes.func.isRequired,
  t: reservationTranslationShape.isRequired,
};

const RequestConfirmationModal = ({ action, overlappingCount, onConfirm, onCancel, t }) => {
  const isDeclineAction = action === "decline-inquiry";
  const title = isDeclineAction ? t.requestActions.confirmDeclineTitle : t.requestActions.confirmAcceptTitle;
  let message = t.requestActions.confirmAcceptNoOverlap;

  if (isDeclineAction) {
    message = t.requestActions.confirmDeclineMessage;
  } else if (overlappingCount > 0) {
    message = formatTemplate(t.requestActions.confirmAcceptWithOverlap, {
      count: overlappingCount,
    });
  }

  const confirmButtonClass = isDeclineAction ? styles.requestActionDecline : styles.requestActionAccept;
  const confirmButtonLabel = isDeclineAction ? t.requestActions.decline : t.requestActions.accept;

  return (
    <div className={styles.modalOverlay}>
      <div className={styles.modalBox}>
        <h3 className={styles.modalTitle}>{title}</h3>
        <p className={styles.modalText}>{message}</p>
        <div className={styles.modalActions}>
          <button className={`${styles.requestActionButton} ${confirmButtonClass}`} onClick={onConfirm}>
            {confirmButtonLabel}
          </button>
          <button className={`${styles.requestActionButton} ${styles.secondaryActionBtn}`} onClick={onCancel}>
            {t.requestActions.cancel}
          </button>
        </div>
      </div>
    </div>
  );
};

RequestConfirmationModal.propTypes = {
  action: PropTypes.string.isRequired,
  overlappingCount: PropTypes.number.isRequired,
  onConfirm: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
  t: reservationTranslationShape.isRequired,
};

const ReservationInfoCard = ({ reservation, loading, t }) => (
  <div className={styles.card}>
    <div className={styles.blockHeader}>
      <span>{t.headings.reservationInfo}</span>
    </div>

    <div className={styles.block}>
      <div className={styles.blockHeader2}>
        <span>{t.headings.checkInInstructions}</span>
      </div>

      <div className={styles.grayBox}>
        <InlineTextOrLoader
          value={buildStayTimeLines(reservation, t).join(", ")}
          isLoading={loading}
          loadingMessage={t.loading.checkInInstructions}
          emptyText={t.empty.noCheckInInstructions}
        />
      </div>
    </div>

    <div className={styles.block}>
      <div className={styles.blockHeader2}>
        <span>{t.headings.houseRules}</span>
      </div>

      <div className={styles.grayBox}>
        <HouseRulesContent houseRules={reservation.houseRules || []} isLoading={loading} t={t} />
      </div>
    </div>

    <div className={styles.block}>
      <div className={styles.blockHeader2}>
        <span>{t.headings.cancellationPolicy}</span>
      </div>

      <CancellationPolicyContent
        cancellationType={reservation.cancellationType}
        cancellationPolicy={reservation.cancellationPolicy}
        isLoading={loading}
        t={t}
      />
    </div>
  </div>
);

ReservationInfoCard.propTypes = {
  reservation: reservationShape.isRequired,
  loading: PropTypes.bool.isRequired,
  t: reservationTranslationShape.isRequired,
};

const ActionsCard = ({ hasReservationData, isDownloadingReceipt, onViewInCalendar, onDownloadReceipt, t }) => (
  <div className={styles.card}>
    <div className={styles.blockHeader}>
      <span>{t.headings.actions}</span>
    </div>

    <button className={styles.primaryBtn} onClick={onViewInCalendar} disabled={!hasReservationData}>
      <FiCalendar /> {t.buttons.viewInCalendar}
    </button>

    <button
      className={styles.secondaryActionBtn}
      onClick={onDownloadReceipt}
      disabled={!hasReservationData || isDownloadingReceipt}>
      <FiDownload /> {isDownloadingReceipt ? t.buttons.preparingReceipt : t.buttons.downloadReceipt}
    </button>
  </div>
);

ActionsCard.propTypes = {
  hasReservationData: PropTypes.bool.isRequired,
  isDownloadingReceipt: PropTypes.bool.isRequired,
  onViewInCalendar: PropTypes.func.isRequired,
  onDownloadReceipt: PropTypes.func.isRequired,
  t: reservationTranslationShape.isRequired,
};

const HostReservationDetails = () => {
  const { language } = useContext(LanguageContext);
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams();
  const initialBooking = location.state?.booking || null;
  const t = hostReservationDetailsTranslations[language] || hostReservationDetailsTranslations.en;
  const { reservationData, setReservationData, loading, error } = useReservationDetailsData(id, initialBooking);
  const [isDownloadingReceipt, setIsDownloadingReceipt] = useState(false);
  const [isUpdatingInquiry, setIsUpdatingInquiry] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [websiteCancellation, setWebsiteCancellation] = useState(null);

  if (error && !reservationData) {
    return <div className={styles.container}>{t.states.failedToLoad}</div>;
  }

  if (!loading && !reservationData) {
    return <div className={styles.container}>{t.states.noReservationFound}</div>;
  }

  const reservation = reservationData || EMPTY_RESERVATION_DETAILS;
  const isShellLoading = loading && !reservationData;
  const hasReservationData = Boolean(reservationData);
  const viewModel = buildReservationViewModel({
    reservation,
    isShellLoading,
    t,
  });
  const showRequestActions = reservation.status === "INQUIRY";
  const showCheckOutAction =
    reservation.status === "PAID" &&
    !reservation.checked_out_at &&
    Date.now() >= new Date(reservation.arrivaldate).getTime();
  const reservationBookingId = getBookingId(reservation);
  const websiteCancellationResult =
    websiteCancellation?.bookingId === reservationBookingId ? websiteCancellation.result : null;
  const showWebsiteCancel =
    Boolean(websiteCancellationResult) ||
    (isWebsiteBooking(reservation) &&
      WEBSITE_CANCELLABLE_STATUSES.has(reservation.status) &&
      !reservation.checked_out_at);
  const formatReservationAmount = (amount) => formatBookingAmount(reservation, amount);

  const handleWebsiteBookingCancelled = (result) => {
    setWebsiteCancellation({ bookingId: reservationBookingId, result });
    setReservationData((currentReservation) =>
      getBookingId(currentReservation) === reservationBookingId
        ? {
            ...currentReservation,
            status: "CANCELLED",
            cancelledAt: Date.now(),
            refund_status: refundStatusAfterCancel(result),
          }
        : currentReservation
    );
  };

  const handleViewInCalendar = () => {
    if (!hasReservationData) {
      return;
    }

    const hostId = normalizeStringValue(getCognitoUserId());
    const calendarContext = buildCalendarContext(reservationData);

    if (hostId && calendarContext.propertyId) {
      persistSelectedPropertyId(hostId, calendarContext.propertyId);
    }

    if (hostId) {
      persistCalendarFocusContext(hostId, calendarContext);
    }

    navigate("/hostdashboard/calendar-pricing", {
      state: {
        calendarContext,
      },
    });
  };

  const handleMessageGuest = () => {
    if (!hasReservationData) {
      return;
    }

    navigate("/hostdashboard/messages", {
      state: {
        messageContext: buildMessageContext(reservationData),
      },
    });
  };

  const executeInquiryAction = async (action) => {
    if (!hasReservationData || isUpdatingInquiry) {
      return;
    }

    const authToken = getAccessToken();
    if (!authToken) {
      toast.error(t.requestActions.updateFailed);
      return;
    }

    setIsUpdatingInquiry(true);

    try {
      const result = await updateInquiryStatus(getBookingId(reservationData), action, authToken);
      const nextStatus = action === "accept-inquiry" ? "AWAITING_PAYMENT" : "DECLINED";
      const declinedCount = Number(result?.declinedCount || 0);

      setReservationData((currentReservation) => {
        if (!currentReservation) {
          return currentReservation;
        }

        return {
          ...currentReservation,
          status: nextStatus,
        };
      });

      if (action === "accept-inquiry") {
        if (result?.paymentLink) {
          notifyAccepted(result);
        } else if (declinedCount > 0) {
          toast.success(
            formatTemplate(t.requestActions.acceptedWithOverlap, {
              count: declinedCount,
            })
          );
        } else {
          toast.success(t.requestActions.accepted);
        }
      } else {
        toast.success(t.requestActions.declined);
      }
    } catch (updateError) {
      console.error("Failed to update request status:", updateError);
      if (action === "accept-inquiry" && updateError?.status === 502 && updateError?.response?.paymentSetupFailed) {
        setReservationData((currentReservation) =>
          currentReservation ? { ...currentReservation, status: "AWAITING_PAYMENT" } : currentReservation
        );
        toast.warning(updateError.message);
      } else {
        toast.error(describeUpdateFailure(updateError, t.requestActions.updateFailed));
      }
    } finally {
      setIsUpdatingInquiry(false);
    }
  };

  const handleAcceptRequest = async () => {
    if (!hasReservationData || isUpdatingInquiry) {
      return;
    }

    const authToken = getAccessToken();
    if (!authToken) {
      toast.error(t.requestActions.updateFailed);
      return;
    }

    setIsUpdatingInquiry(true);

    try {
      const bookingsPayload = await getReservationsFromToken(authToken);
      const overlappingCount = mapReservations(bookingsPayload).filter((booking) =>
        isOverlappingInquiry(booking, reservationData)
      ).length;

      setConfirmAction({
        action: "accept-inquiry",
        overlappingCount,
      });
    } catch (loadError) {
      console.error("Failed to prepare inquiry confirmation:", loadError);
      setConfirmAction({
        action: "accept-inquiry",
        overlappingCount: 0,
      });
    } finally {
      setIsUpdatingInquiry(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!confirmAction?.action) {
      return;
    }

    const action = confirmAction.action;
    setConfirmAction(null);
    await executeInquiryAction(action);
  };

  const handleDeclineRequest = async () => {
    if (!hasReservationData || isUpdatingInquiry) {
      return;
    }

    setConfirmAction({
      action: "decline-inquiry",
      overlappingCount: 0,
    });
  };

  const handleCheckOutGuest = async () => {
    if (!hasReservationData || isCheckingOut) {
      return;
    }

    if (!window.confirm(t.checkOutAction.confirmMessage)) {
      return;
    }

    const authToken = getAccessToken();
    if (!authToken) {
      toast.error(t.checkOutAction.failed);
      return;
    }

    setIsCheckingOut(true);

    try {
      await updateInquiryStatus(getBookingId(reservationData), "mark-checked-out", authToken);

      setReservationData((currentReservation) => {
        if (!currentReservation) {
          return currentReservation;
        }

        return {
          ...currentReservation,
          checked_out_at: Date.now(),
        };
      });

      toast.success(t.checkOutAction.success);
    } catch (checkOutError) {
      console.error("Failed to mark booking checked out:", checkOutError);
      toast.error(t.checkOutAction.failed);
    } finally {
      setIsCheckingOut(false);
    }
  };

  const handleDownloadReceipt = async () => {
    if (!hasReservationData || isDownloadingReceipt) {
      return;
    }

    setIsDownloadingReceipt(true);

    try {
      await downloadReservationReceiptPdf(buildReservationReceiptPayload(reservationData, t));
    } catch (downloadError) {
      console.error("Failed to download reservation receipt:", downloadError);
    } finally {
      setIsDownloadingReceipt(false);
    }
  };

  return (
    <div className={styles.container}>
      <button className={styles.back} onClick={() => navigate(-1)}>
        <FiArrowLeft />
        {t.buttons.back}
      </button>

      <h1 className={styles.title}>{viewModel.title}</h1>

      <div className={styles.meta}>
        <span className={`${styles.status} ${STATUS_CLASS[toDisplayStatus(reservation)] || ""}`}>
          {viewModel.statusMeta.icon}
          {viewModel.statusMeta.label}
        </span>

        <div className={styles.channel}>
          {isShellLoading ? (
            <InlineLoader message={t.loading.summary} />
          ) : (
            `${t.labels.bookedVia} ${viewModel.channelText}`
          )}
        </div>
      </div>

      <div className={styles.layout}>
        <div className={styles.left}>
          <PropertyCard reservation={reservation} viewModel={viewModel} loading={loading} t={t} />
          <GuestCard
            reservation={reservation}
            viewModel={viewModel}
            loading={loading}
            hasReservationData={hasReservationData}
            t={t}
            onMessageGuest={handleMessageGuest}
          />
          <GuestScreeningCard screening={reservation.guestScreening} />
          <PaymentCard reservation={reservation} viewModel={viewModel} isLoading={isShellLoading} t={t} />
        </div>

        <div className={styles.right}>
          {showRequestActions ? (
            <RequestActionsCard
              isBusy={isUpdatingInquiry}
              onAccept={handleAcceptRequest}
              onDecline={handleDeclineRequest}
              t={t}
            />
          ) : null}
          {showCheckOutAction ? (
            <CheckOutActionCard isBusy={isCheckingOut} onCheckOut={handleCheckOutGuest} t={t} />
          ) : null}
          {showWebsiteCancel ? (
            <WebsiteBookingCancelCard
              key={reservationBookingId}
              bookingId={reservationBookingId}
              isPaid={reservation.status === "PAID"}
              refundAmount={websiteRefundAmount(reservation, viewModel.total)}
              formatAmount={formatReservationAmount}
              cancellation={websiteCancellationResult}
              onCancelled={handleWebsiteBookingCancelled}
              t={t.websiteCancel}
            />
          ) : null}
          <ReservationInfoCard reservation={reservation} loading={loading} t={t} />
          <ActionsCard
            hasReservationData={hasReservationData}
            isDownloadingReceipt={isDownloadingReceipt}
            onViewInCalendar={handleViewInCalendar}
            onDownloadReceipt={handleDownloadReceipt}
            t={t}
          />
        </div>
      </div>

      {confirmAction ? (
        <RequestConfirmationModal
          action={confirmAction.action}
          overlappingCount={confirmAction.overlappingCount}
          onConfirm={handleConfirmAction}
          onCancel={() => setConfirmAction(null)}
          t={t}
        />
      ) : null}
    </div>
  );
};

export default HostReservationDetails;
