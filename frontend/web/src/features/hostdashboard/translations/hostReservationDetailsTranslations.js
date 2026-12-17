import en from "../../../content/en.json";
import nl from "../../../content/nl.json";
import de from "../../../content/de.json";
import es from "../../../content/es.json";

const REFUND_STATUS_TRANSLATIONS = Object.freeze({
  en: { label: "Refund status", refunded: "Refunded", not_refunded: "Not refunded", unknown: "Unknown" },
  nl: { label: "Terugbetalingsstatus", refunded: "Terugbetaald", not_refunded: "Niet terugbetaald", unknown: "Onbekend" },
  de: { label: "Erstattungsstatus", refunded: "Erstattet", not_refunded: "Nicht erstattet", unknown: "Unbekannt" },
  es: { label: "Estado del reembolso", refunded: "Reembolsado", not_refunded: "No reembolsado", unknown: "Desconocido" },
});

const RECEIPT_DATE_LABEL_TRANSLATIONS = Object.freeze({
  en: { paymentDate: "Payment date", cancelledOn: "Cancelled on" },
  nl: { paymentDate: "Betaaldatum", cancelledOn: "Geannuleerd op" },
  de: { paymentDate: "Zahlungsdatum", cancelledOn: "Storniert am" },
  es: { paymentDate: "Fecha de pago", cancelledOn: "Fecha de cancelación" },
});

const DEFAULT_RESERVATION_DETAILS_TRANSLATION = Object.freeze({
  pageTitle: "Reservation details",
  buttons: {
    back: "Back",
    messageGuest: "Message guest",
    viewInCalendar: "View in calendar",
    preparingReceipt: "Preparing receipt...",
    downloadReceipt: "Download receipt",
  },
  headings: {
    property: "Property",
    guest: "Guest",
    specialRequest: "Special request",
    payment: "Payment",
    reservationInfo: "Reservation information",
    checkInInstructions: "Check-in instructions",
    houseRules: "House rules",
    cancellationPolicy: "Cancellation policy",
    actions: "Actions",
  },
  labels: {
    loadingLocation: "Loading location...",
    locationUnavailable: "Location unavailable",
    loadingValue: "Loading...",
    unavailable: "Unavailable",
    bookedOn: "Booked on",
    paymentDate: "Payment date",
    cancelledOn: "Cancelled on",
    guestFallbackName: "Guest",
    night: "night",
    nights: "nights",
    guest: "guest",
    guests: "guests",
    checkIn: "Check-in",
    checkOut: "Check-out",
    checkOutBy: "by",
    propertyImageAlt: "Property image",
    reservationId: "Reservation ID",
    confirmation: "Confirmation",
    cleaningFee: "Cleaning fee",
    total: "Total",
    totalPaid: "Total paid",
    totalToPay: "Total to pay",
    method: "Method",
    bookedVia: "Booked via",
    collectedByChannel: "Collected by the channel",
  },
  loading: {
    status: "Loading status...",
    payment: "Loading payment...",
    paymentStatus: "Loading payment status...",
    amount: "Loading amount...",
    reservationDetails: "Loading reservation details...",
    houseRules: "Loading house rules...",
    cancellationPolicy: "Loading cancellation policy...",
    checkInInstructions: "Loading check-in instructions...",
    guestEmail: "Loading guest email...",
    guestPhone: "Loading guest phone...",
    summary: "Loading summary...",
  },
  empty: {
    reservation: "Reservation",
    paymentStatusUnavailable: "Payment status unavailable",
    noHouseRulesSpecified: "No house rules specified",
    noCancellationPolicySelected: "No cancellation policy selected",
    noCheckInInstructions: "No check-in instructions",
  },
  status: {
    PAID: "Paid",
    AWAITING_PAYMENT: "Reserved",
    FAILED: "Failed",
    DECLINED: "Declined",
    CANCELLED: "Cancelled",
    INQUIRY: "Request",
    EXPIRED: "Expired",
    CLOSED: "Closed",
  },
  paymentStatus: {
    PAID: {
      label: "Paid",
      text: "Payment received",
    },
    AWAITING_PAYMENT: {
      label: "Awaiting payment",
      text: "Awaiting payment",
    },
    FAILED: {
      label: "Failed",
      text: "Payment failed",
    },
    DECLINED: {
      label: "Declined",
      text: "Request declined",
    },
    CANCELLED: {
      label: "Cancelled",
      text: "Reservation cancelled",
    },
    INQUIRY: {
      label: "Request",
      text: "Pending request",
    },
    EXPIRED: {
      label: "Expired",
      text: "Payment not received in time",
    },
  },
  requestActions: {
    title: "Request actions",
    subtitle: "Review this request before you accept or decline it.",
    accept: "Accept",
    decline: "Decline",
    cancel: "Cancel",
    confirmAcceptTitle: "Accept this request?",
    confirmAcceptNoOverlap: "Are you sure you want to accept this request?",
    confirmAcceptWithOverlap:
      "There are {count} other overlapping pending requests for this property. Accepting will automatically decline them.",
    confirmDeclineTitle: "Decline this request?",
    confirmDeclineMessage: "Are you sure you want to decline this request?",
    accepted: "Request accepted.",
    acceptedWithOverlap:
      "Request accepted. {count} other overlapping requests were automatically declined.",
    declined: "Request declined.",
    updateFailed: "Failed to update request status.",
  },
  checkOutAction: {
    title: "Check out guest",
    subtitle: "Mark this booking as checked out once the guest has left. This creates a cleaning task.",
    button: "Check out guest",
    checkingOut: "Checking out...",
    confirmMessage: "Mark this booking as checked out? This cannot be undone.",
    success: "Booking marked as checked out.",
    failed: "Failed to mark booking as checked out.",
  },
  websiteCancel: {
    title: "Cancel booking",
    subtitlePaid: "The guest booked and paid on your website. If you cancel, the guest gets the full amount back.",
    subtitleUnpaid: "The guest has a payment link for this booking. If you cancel, the link stops working.",
    button: "Cancel booking",
    cancelling: "Cancelling...",
    confirmTitle: "Cancel this booking?",
    confirmPaid: "The guest gets a full refund of {amount}. This cannot be undone.",
    confirmUnpaid: "The guest's payment link stops working and nothing is charged. This cannot be undone.",
    keep: "Keep booking",
    failed: "The booking was not cancelled. Please try again.",
    unconfirmed:
      "We could not confirm the cancellation. Reload the page to see whether the booking is cancelled before you try again.",
    signedOut: "You are signed out. Sign in again, then cancel the booking.",
    cancelledTitle: "Booking cancelled",
    cancelledPaid: "The guest gets a full refund of {amount}.",
    cancelledUnpaid: "Nothing was charged, and the guest's payment link no longer works.",
    refundPending:
      "The refund of {amount} is not confirmed yet, so Domits support arranges it with the guest. You do not need to do anything.",
  },
  states: {
    failedToLoad: "Failed to load reservation details.",
    noReservationFound: "No reservation found.",
  },
});

const mergeReservationDetailsTranslation = (translation = {}, locale = "en") => ({
  ...DEFAULT_RESERVATION_DETAILS_TRANSLATION,
  ...translation,
  buttons: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.buttons,
    ...translation?.buttons,
  },
  headings: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.headings,
    ...translation?.headings,
  },
  labels: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.labels,
    ...RECEIPT_DATE_LABEL_TRANSLATIONS[locale],
    ...translation?.labels,
  },
  loading: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.loading,
    ...translation?.loading,
  },
  empty: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.empty,
    ...translation?.empty,
  },
  status: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.status,
    ...translation?.status,
  },
  refundStatus: {
    ...REFUND_STATUS_TRANSLATIONS[locale],
    ...translation?.refundStatus,
  },
  paymentStatus: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus,
    ...translation?.paymentStatus,
    PAID: {
      ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus.PAID,
      ...translation?.paymentStatus?.PAID,
    },
    AWAITING_PAYMENT: {
      ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus.AWAITING_PAYMENT,
      ...translation?.paymentStatus?.AWAITING_PAYMENT,
    },
    FAILED: {
      ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus.FAILED,
      ...translation?.paymentStatus?.FAILED,
    },
    DECLINED: {
      ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus.DECLINED,
      ...translation?.paymentStatus?.DECLINED,
    },
    CANCELLED: {
      ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus.CANCELLED,
      ...translation?.paymentStatus?.CANCELLED,
    },
    INQUIRY: {
      ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.paymentStatus.INQUIRY,
      ...translation?.paymentStatus?.INQUIRY,
    },
  },
  requestActions: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.requestActions,
    ...translation?.requestActions,
  },
  checkOutAction: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.checkOutAction,
    ...translation?.checkOutAction,
  },
  websiteCancel: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.websiteCancel,
    ...translation?.websiteCancel,
  },
  states: {
    ...DEFAULT_RESERVATION_DETAILS_TRANSLATION.states,
    ...translation?.states,
  },
});

const hostReservationDetailsTranslations = {
  en: mergeReservationDetailsTranslation(en.hostDashboard?.reservationDetails, "en"),
  nl: mergeReservationDetailsTranslation(nl.hostDashboard?.reservationDetails, "nl"),
  de: mergeReservationDetailsTranslation(de.hostDashboard?.reservationDetails, "de"),
  es: mergeReservationDetailsTranslation(es.hostDashboard?.reservationDetails, "es"),
};

export default hostReservationDetailsTranslations;
