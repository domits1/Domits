import React from "react";
import PropTypes from "prop-types";
import styles from "./QuoteAvailabilitySection.module.scss";
import GuestCountField from "./GuestCountField";
import BookingRequestForm, { NO_HOUSE_RULES_BOX, houseRulesBoxPropType } from "./BookingRequestForm";
import BookingRequestSuccess from "./BookingRequestSuccess";
import PanoramaPageLink from "../templates/PanoramaPageLink";
import { QUOTE_STALE_REASONS, QUOTE_STATUS } from "./useWebsiteQuote";
import { BOOKING_REQUEST_STATUS } from "./useWebsiteBookingRequest";
import { QUOTE_ERROR_SCOPES, resolveQuoteErrorPresentation } from "./quoteErrorCopy";
import {
  BOOKING_REQUEST_ERROR_SCOPES,
  BOOKING_REQUEST_RECOVERY,
  resolveBookingRequestErrorPresentation,
} from "./bookingRequestErrorCopy";
import { EMPTY_BOOKING_GUEST } from "./bookingRequestContact";
import { countStayNights, formatQuoteValidUntil, formatStayDate } from "./quoteSelection";
import { formatSiteMoney } from "../formatSiteMoney";

const IDLE_BOOKING_STATE = Object.freeze({ status: BOOKING_REQUEST_STATUS.IDLE, result: null, error: null });
const noop = () => {};

const pluralizeNights = (count) => `${count} ${count === 1 ? "night" : "nights"}`;

const resolveStaySummary = ({ checkIn, checkOut }) => {
  if (!checkIn) {
    return "Pick a check-in date";
  }
  if (!checkOut) {
    return "Now pick a check-out date";
  }
  return `${formatStayDate(checkIn)} → ${formatStayDate(checkOut)}`;
};

const STALE_NOTICES = Object.freeze({
  [QUOTE_STALE_REASONS.EXPIRED]: "Price expired — check again",
  [QUOTE_STALE_REASONS.REJECTED]: "Price needs re-checking — check again",
});

const resolveStaleNotice = (staleReason) => STALE_NOTICES[staleReason] || "Selection changed — check again";

export const deriveQuoteView = (quoteState) => {
  const isLoading = quoteState.status === QUOTE_STATUS.LOADING;
  const isStale = quoteState.status === QUOTE_STATUS.STALE;
  const isQuoted = quoteState.status === QUOTE_STATUS.SUCCESS && Boolean(quoteState.quote);
  const showBreakdown = Boolean(quoteState.quote) && (isQuoted || isStale);
  const errorPresentation =
    quoteState.status === QUOTE_STATUS.ERROR ? resolveQuoteErrorPresentation(quoteState.error) : null;

  return {
    isLoading,
    isStale,
    isQuoted,
    showBreakdown,
    datesError: errorPresentation?.scope === QUOTE_ERROR_SCOPES.DATES ? errorPresentation.message : "",
    guestsError: errorPresentation?.scope === QUOTE_ERROR_SCOPES.GUESTS ? errorPresentation.message : "",
    panelError: errorPresentation?.scope === QUOTE_ERROR_SCOPES.PANEL ? errorPresentation : null,
  };
};

const deriveBookingView = (bookingState) => {
  const bookingPresentation =
    bookingState.status === BOOKING_REQUEST_STATUS.ERROR
      ? resolveBookingRequestErrorPresentation(bookingState.error)
      : null;

  return {
    isSubmitting: bookingState.status === BOOKING_REQUEST_STATUS.SUBMITTING,
    bookingSucceeded: bookingState.status === BOOKING_REQUEST_STATUS.SUCCESS && Boolean(bookingState.result),
    bookingPanelError: bookingPresentation?.scope === BOOKING_REQUEST_ERROR_SCOPES.PANEL ? bookingPresentation : null,
    bookingQuoteNotice: bookingPresentation?.scope === BOOKING_REQUEST_ERROR_SCOPES.QUOTE ? bookingPresentation : null,
    bookingDatesError:
      bookingPresentation?.scope === BOOKING_REQUEST_ERROR_SCOPES.DATES ? bookingPresentation.message : "",
    bookingContactError:
      bookingPresentation?.scope === BOOKING_REQUEST_ERROR_SCOPES.CONTACT ? bookingPresentation.message : "",
  };
};

export function QuoteBreakdown({ quote, isStale, staleReason }) {
  const { priceBreakdown, nights } = quote;
  const nightlyRate = nights > 0 ? Math.round(priceBreakdown.nightlyBaseTotal / nights) : null;
  const validUntil = formatQuoteValidUntil(quote.expiresAt);
  const formatMoney = (amount) => formatSiteMoney(amount, priceBreakdown.currency);

  return (
    <div className={`${styles.breakdown} ${isStale ? styles.breakdownStale : ""}`.trim()} aria-live="polite">
      {isStale ? <p className={styles.staleNotice}>{resolveStaleNotice(staleReason)}</p> : null}
      <dl className={styles.breakdownList}>
        <div className={styles.breakdownRow}>
          <dt>{`${formatMoney(nightlyRate)} × ${pluralizeNights(nights)}`}</dt>
          <dd>{formatMoney(priceBreakdown.nightlyBaseTotal)}</dd>
        </div>
        {priceBreakdown.cleaningFee > 0 ? (
          <div className={styles.breakdownRow}>
            <dt>Cleaning fee</dt>
            <dd>{formatMoney(priceBreakdown.cleaningFee)}</dd>
          </div>
        ) : null}
        <div className={`${styles.breakdownRow} ${styles.breakdownTotal}`}>
          <dt>Total</dt>
          <dd>{formatMoney(priceBreakdown.total)}</dd>
        </div>
      </dl>
      {!isStale && validUntil ? <p className={styles.validity}>{`Valid until ${validUntil}`}</p> : null}
    </div>
  );
}

QuoteBreakdown.propTypes = {
  quote: PropTypes.shape({
    nights: PropTypes.number.isRequired,
    expiresAt: PropTypes.string,
    priceBreakdown: PropTypes.shape({
      currency: PropTypes.string,
      nightlyBaseTotal: PropTypes.number.isRequired,
      cleaningFee: PropTypes.number.isRequired,
      total: PropTypes.number.isRequired,
    }).isRequired,
  }).isRequired,
  isStale: PropTypes.bool.isRequired,
  staleReason: PropTypes.string,
};

export function QuotePanelAlert({ presentation, requestId, contactHref, onRetry }) {
  const showActions = presentation.canRetry || (presentation.showContact && contactHref) || presentation.showReference;

  return (
    <div className={styles.alert} role="alert">
      <p className={styles.alertMessage}>{presentation.message}</p>
      {showActions ? (
        <div className={styles.alertActions}>
          {presentation.canRetry ? (
            <button type="button" className={styles.secondaryAction} onClick={onRetry}>
              Try again
            </button>
          ) : null}
          {presentation.showContact && contactHref ? (
            <a className={styles.contactLink} href={contactHref} target="_blank" rel="noreferrer">
              Contact the host
            </a>
          ) : null}
          {presentation.showReference && requestId ? (
            <p className={styles.reference}>{`Reference: ${requestId}`}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

QuotePanelAlert.propTypes = {
  presentation: PropTypes.shape({
    message: PropTypes.string.isRequired,
    canRetry: PropTypes.bool,
    showContact: PropTypes.bool,
    showReference: PropTypes.bool,
  }).isRequired,
  requestId: PropTypes.string,
  contactHref: PropTypes.string,
  onRetry: PropTypes.func.isRequired,
};

const toAlertPresentation = (bookingPresentation) => ({
  message: bookingPresentation.message,
  canRetry: bookingPresentation.recovery === BOOKING_REQUEST_RECOVERY.RETRY,
  showContact: bookingPresentation.showContact,
  showReference: bookingPresentation.showReference,
});

function StayBlock({ checkIn, checkOut, nights, minimumStay, bookingSucceeded, datesError }) {
  return (
    <div className={styles.stayBlock}>
      <p className={styles.staySummary}>{resolveStaySummary({ checkIn, checkOut })}</p>
      {nights > 0 ? <p className={styles.stayNights}>{pluralizeNights(nights)}</p> : null}
      {minimumStay > 0 && !bookingSucceeded ? (
        <p className={styles.hint}>{`Minimum stay: ${pluralizeNights(minimumStay)}`}</p>
      ) : null}
      {datesError ? (
        <p className={styles.fieldError} role="alert">
          {datesError}
        </p>
      ) : null}
    </div>
  );
}

StayBlock.propTypes = {
  checkIn: PropTypes.string,
  checkOut: PropTypes.string,
  nights: PropTypes.number.isRequired,
  minimumStay: PropTypes.number,
  bookingSucceeded: PropTypes.bool.isRequired,
  datesError: PropTypes.string.isRequired,
};

function BookingQuoteNotice({ notice, requestId }) {
  return (
    <div className={styles.notice} role="status">
      <p className={styles.noticeMessage}>{notice.message}</p>
      {notice.showReference && requestId ? <p className={styles.reference}>{`Reference: ${requestId}`}</p> : null}
    </div>
  );
}

BookingQuoteNotice.propTypes = {
  notice: PropTypes.shape({
    message: PropTypes.string.isRequired,
    showReference: PropTypes.bool,
  }).isRequired,
  requestId: PropTypes.string.isRequired,
};

function QuotePanelBody({
  guests,
  onGuestsChange,
  capacity,
  quoteState,
  quoteView,
  onRequestQuote,
  contactHref,
  bookingView,
  bookingRequestId,
  guest,
  guestErrors,
  onGuestChange,
  onSubmitBookingRequest,
  hideAction,
  canRequestQuote,
  showRequestForm,
  requestHref,
  houseRulesBox,
}) {
  const { isLoading, isStale, showBreakdown, guestsError, panelError } = quoteView;
  const { isSubmitting, bookingPanelError, bookingQuoteNotice, bookingContactError } = bookingView;

  return (
    <>
      <GuestCountField
        value={guests}
        onChange={onGuestsChange}
        max={capacity}
        disabled={isLoading || isSubmitting}
        errorMessage={guestsError}
      />

      {hideAction ? null : (
        <button type="button" className={styles.action} onClick={onRequestQuote} disabled={!canRequestQuote}>
          {isLoading ? "Checking…" : "Check availability"}
        </button>
      )}

      {panelError ? (
        <QuotePanelAlert
          presentation={panelError}
          requestId={quoteState.error?.requestId || ""}
          contactHref={contactHref}
          onRetry={onRequestQuote}
        />
      ) : null}

      {showBreakdown ? (
        <QuoteBreakdown quote={quoteState.quote} isStale={isStale} staleReason={quoteState.staleReason} />
      ) : null}

      {bookingQuoteNotice ? <BookingQuoteNotice notice={bookingQuoteNotice} requestId={bookingRequestId} /> : null}

      {bookingPanelError ? (
        <QuotePanelAlert
          presentation={toAlertPresentation(bookingPanelError)}
          requestId={bookingRequestId}
          contactHref={contactHref}
          onRetry={onSubmitBookingRequest}
        />
      ) : null}

      {requestHref ? (
        <PanoramaPageLink href={requestHref} className={`${styles.action} ${styles.requestLink}`}>
          Request to book
        </PanoramaPageLink>
      ) : null}

      {showRequestForm ? (
        <BookingRequestForm
          guest={guest}
          onGuestChange={onGuestChange}
          onSubmit={onSubmitBookingRequest}
          isSubmitting={isSubmitting}
          fieldErrors={guestErrors}
          formError={bookingContactError}
          houseRulesBox={houseRulesBox}
        />
      ) : null}
    </>
  );
}

const quoteStatePropType = PropTypes.shape({
  status: PropTypes.oneOf(Object.values(QUOTE_STATUS)).isRequired,
  quote: PropTypes.shape({}),
  error: PropTypes.shape({
    code: PropTypes.string,
    message: PropTypes.string,
    requestId: PropTypes.string,
  }),
  staleReason: PropTypes.string,
});

const bookingStatePropType = PropTypes.shape({
  status: PropTypes.oneOf(Object.values(BOOKING_REQUEST_STATUS)).isRequired,
  result: PropTypes.shape({
    checkIn: PropTypes.string,
    checkOut: PropTypes.string,
  }),
  error: PropTypes.shape({
    code: PropTypes.string,
    message: PropTypes.string,
    requestId: PropTypes.string,
  }),
});

const guestPropType = PropTypes.shape({
  name: PropTypes.string,
  email: PropTypes.string,
});

QuotePanelBody.propTypes = {
  guests: PropTypes.number.isRequired,
  onGuestsChange: PropTypes.func.isRequired,
  capacity: PropTypes.number,
  quoteState: quoteStatePropType.isRequired,
  quoteView: PropTypes.shape({
    isLoading: PropTypes.bool.isRequired,
    isStale: PropTypes.bool.isRequired,
    showBreakdown: PropTypes.bool.isRequired,
    guestsError: PropTypes.string.isRequired,
    panelError: PropTypes.shape({}),
  }).isRequired,
  onRequestQuote: PropTypes.func.isRequired,
  contactHref: PropTypes.string,
  bookingView: PropTypes.shape({
    isSubmitting: PropTypes.bool.isRequired,
    bookingPanelError: PropTypes.shape({}),
    bookingQuoteNotice: PropTypes.shape({}),
    bookingContactError: PropTypes.string.isRequired,
  }).isRequired,
  bookingRequestId: PropTypes.string.isRequired,
  guest: guestPropType.isRequired,
  guestErrors: guestPropType.isRequired,
  onGuestChange: PropTypes.func.isRequired,
  onSubmitBookingRequest: PropTypes.func.isRequired,
  hideAction: PropTypes.bool.isRequired,
  canRequestQuote: PropTypes.bool.isRequired,
  showRequestForm: PropTypes.bool.isRequired,
  requestHref: PropTypes.string.isRequired,
  houseRulesBox: houseRulesBoxPropType.isRequired,
};

export default function QuotePanel({
  range,
  guests,
  onGuestsChange,
  capacity = null,
  minimumStay = null,
  quoteState,
  onRequestQuote,
  contactHref = null,
  bookingState = IDLE_BOOKING_STATE,
  guest = EMPTY_BOOKING_GUEST,
  guestErrors = {},
  onGuestChange = noop,
  onSubmitBookingRequest = noop,
  houseRulesBox = NO_HOUSE_RULES_BOX,
  buildRequestHref = null,
}) {
  const quoteView = deriveQuoteView(quoteState);
  const bookingView = deriveBookingView(bookingState);

  const stay = bookingView.bookingSucceeded && bookingState.result.checkIn ? bookingState.result : range;
  const checkIn = stay?.checkIn || null;
  const checkOut = stay?.checkOut || null;
  const nights = countStayNights(checkIn, checkOut);

  const datesError = quoteView.datesError || bookingView.bookingDatesError;
  const hideAction = Boolean(quoteView.panelError?.hideAction || bookingView.bookingPanelError?.hideAction);
  const canRequestQuote = nights > 0 && guests >= 1 && !quoteView.isLoading && !bookingView.isSubmitting;
  const canRequestToBook = quoteView.isQuoted && !hideAction;
  const requestHref =
    canRequestToBook && buildRequestHref
      ? buildRequestHref({ ...quoteState.quote, guests: quoteState.quote.guestCount })
      : "";
  const showRequestForm = canRequestToBook && !buildRequestHref;
  const bookingRequestId = bookingState.error?.requestId || "";

  return (
    <aside className={styles.panel} aria-labelledby="website-quote-panel-title">
      <h3 id="website-quote-panel-title" className={styles.panelTitle}>
        Check availability &amp; price
      </h3>

      <StayBlock
        checkIn={checkIn}
        checkOut={checkOut}
        nights={nights}
        minimumStay={minimumStay}
        bookingSucceeded={bookingView.bookingSucceeded}
        datesError={datesError}
      />

      {bookingView.bookingSucceeded ? (
        <BookingRequestSuccess result={bookingState.result} guestEmail={guest?.email || ""} />
      ) : (
        <QuotePanelBody
          guests={guests}
          onGuestsChange={onGuestsChange}
          capacity={capacity}
          quoteState={quoteState}
          quoteView={quoteView}
          onRequestQuote={onRequestQuote}
          contactHref={contactHref}
          bookingView={bookingView}
          bookingRequestId={bookingRequestId}
          guest={guest}
          guestErrors={guestErrors}
          onGuestChange={onGuestChange}
          onSubmitBookingRequest={onSubmitBookingRequest}
          hideAction={hideAction}
          canRequestQuote={canRequestQuote}
          showRequestForm={showRequestForm}
          requestHref={requestHref}
          houseRulesBox={houseRulesBox}
        />
      )}
    </aside>
  );
}

QuotePanel.propTypes = {
  range: PropTypes.shape({
    checkIn: PropTypes.string,
    checkOut: PropTypes.string,
  }).isRequired,
  guests: PropTypes.number.isRequired,
  onGuestsChange: PropTypes.func.isRequired,
  capacity: PropTypes.number,
  minimumStay: PropTypes.number,
  quoteState: quoteStatePropType.isRequired,
  onRequestQuote: PropTypes.func.isRequired,
  contactHref: PropTypes.string,
  bookingState: bookingStatePropType,
  guest: guestPropType,
  guestErrors: guestPropType,
  onGuestChange: PropTypes.func,
  onSubmitBookingRequest: PropTypes.func,
  houseRulesBox: houseRulesBoxPropType,
  buildRequestHref: PropTypes.func,
};
