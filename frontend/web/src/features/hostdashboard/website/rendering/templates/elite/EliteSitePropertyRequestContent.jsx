import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useNavigate } from "react-router-dom";
import styles from "./eliteSitePage.module.scss";
import requestStyles from "./eliteSitePropertyRequest.module.scss";
import quoteStyles from "../../booking/QuoteAvailabilitySection.module.scss";
import PanoramaPageLink from "../PanoramaPageLink";
import EliteSitePropertyRequestForm from "./EliteSitePropertyRequestForm";
import EliteSitePropertyBookingPanel from "./EliteSitePropertyBookingPanel";
import { QuoteBreakdown, QuotePanelAlert, deriveQuoteView } from "../../booking/QuotePanel";
import { QUOTE_STALE_REASONS, QUOTE_STATUS, useWebsiteQuote } from "../../booking/useWebsiteQuote";
import { BOOKING_REQUEST_STATUS, useWebsiteBookingRequest } from "../../booking/useWebsiteBookingRequest";
import {
  BOOKING_REQUEST_ERROR_SCOPES as SCOPES,
  BOOKING_REQUEST_RECOVERY as RECOVERY,
  resolveBookingRequestErrorPresentation,
} from "../../booking/bookingRequestErrorCopy";
import {
  EMPTY_REQUEST_DETAILS,
  REQUEST_DETAIL_MESSAGES,
  fingerprintRequestHouseRules,
  listRequestHouseRules,
  validateRequestDetails,
} from "./eliteSitePropertyRequestDetails";
import { resolveDefaultGuestCount, resolveGuestCapacity, resolveHostContactHref } from "../../booking/quoteModel";
import { formatStayDate } from "../../booking/quoteSelection";
import { getOrCreateVisitorId } from "../../../services/websiteVisitorId";
import { hasEliteHeaderPhoto, resolveEliteLocation } from "./eliteSitePageContent";

const CHOOSE_DATES_TEXT = "Choose your dates to request this stay.";
const REQUEST_STEPS = Object.freeze(["Your details", "Host confirms", "You pay"]);
const FIELD_BY_ERROR_CODE = Object.freeze({ invalid_guest_phone: "phone", invalid_guest_message: "message" });

const toAlert = (presentation) => ({
  ...presentation,
  canRetry: presentation.canRetry ?? presentation.recovery === RECOVERY.RETRY,
});

const readIdempotencyScope = (booking, quote) =>
  [booking.propertyId || "main", quote.checkIn, quote.checkOut, quote.guestCount].join(" ");

const recoverFromSendError = (error, { onFieldError, onDatesTaken, onRequote, onRecheck }) => {
  const field = FIELD_BY_ERROR_CODE[error.code];
  const presentation = resolveBookingRequestErrorPresentation(error);
  if (field) {
    onFieldError({ [field]: error.message || REQUEST_DETAIL_MESSAGES[field] });
  } else if (presentation.scope === SCOPES.DATES) {
    onDatesTaken(presentation.message);
  } else if (presentation.recovery === RECOVERY.REQUOTE) {
    onRequote();
  } else if (presentation.recovery === RECOVERY.RECHECK) {
    onRecheck();
  }
};

const readSendError = (bookingState) =>
  bookingState.status === BOOKING_REQUEST_STATUS.ERROR && !FIELD_BY_ERROR_CODE[bookingState.error.code]
    ? resolveBookingRequestErrorPresentation(bookingState.error)
    : null;

function RequestSteps() {
  return (
    <ol className={requestStyles.steps} aria-label="How booking works">
      {REQUEST_STEPS.map((step, index) => (
        <li key={step} aria-current={index === 0 ? "step" : undefined}>
          <span className={requestStyles.stepNumber}>{index + 1}</span>
          {step}
        </li>
      ))}
    </ol>
  );
}

function RequestStaySummary({ model, title, selection, quoteState, quoteView, propertyHref, onCheckAgain }) {
  const location = resolveEliteLocation(model);
  const photo = hasEliteHeaderPhoto(model.media) ? model.media.heroImage : "";

  return (
    <aside className={styles.elitePriceCard} aria-label="Your stay">
      {photo ? <img className={requestStyles.summaryPhoto} src={photo} alt={title} /> : null}
      <div>
        <p className={requestStyles.summaryTitle}>{title}</p>
        {location ? <p className={requestStyles.summaryLocation}>{location}</p> : null}
      </div>
      <dl className={requestStyles.facts}>
        <div>
          <dt>Dates</dt>
          <dd>{`${formatStayDate(selection.checkIn)} to ${formatStayDate(selection.checkOut)}`}</dd>
        </div>
        <div>
          <dt>Guests</dt>
          <dd>{selection.guests}</dd>
        </div>
      </dl>
      {quoteView.showBreakdown ? (
        <QuoteBreakdown quote={quoteState.quote} isStale={quoteView.isStale} staleReason={quoteState.staleReason} />
      ) : null}
      {quoteView.isLoading ? <p className={quoteStyles.hint}>Checking the price…</p> : null}
      {quoteView.isStale ? (
        <button type="button" className={quoteStyles.secondaryAction} onClick={onCheckAgain}>
          Check the price again
        </button>
      ) : null}
      <PanoramaPageLink href={propertyHref} className={styles.eliteCrumbLink}>
        Change dates or guests
      </PanoramaPageLink>
    </aside>
  );
}

RequestStaySummary.propTypes = {
  model: PropTypes.shape({ media: PropTypes.object }).isRequired,
  title: PropTypes.string.isRequired,
  selection: PropTypes.object.isRequired,
  quoteState: PropTypes.object.isRequired,
  quoteView: PropTypes.object.isRequired,
  propertyHref: PropTypes.string.isRequired,
  onCheckAgain: PropTypes.func.isRequired,
};

export default function EliteSitePropertyRequestContent({
  model,
  title,
  booking,
  stay,
  rules,
  propertyHref,
  otherPropertiesHref,
  sentHref,
  buildRequestHref,
}) {
  const navigate = useNavigate();
  const sessionId = useMemo(() => getOrCreateVisitorId(), []);
  const [selection] = useState(() => ({
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    guests: stay.guests ?? resolveDefaultGuestCount(resolveGuestCapacity(model)),
  }));
  const hasStay = Boolean(selection.checkIn && selection.checkOut);
  const { siteId, propertyId } = booking;
  const { requestQuote, markStale, ...quoteState } = useWebsiteQuote({ siteId, sessionId, propertyId });
  const { submitBookingRequest, ...bookingState } = useWebsiteBookingRequest({ siteId, sessionId });
  const [details, setDetails] = useState(EMPTY_REQUEST_DETAILS);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorFocusRequest, setErrorFocusRequest] = useState(0);
  const showFieldErrors = (errors) => {
    setFieldErrors(errors);
    setErrorFocusRequest((count) => count + 1);
  };
  const { checkInLabel, checkOutLabel, checkInTime, checkOutTime } = model.stay ?? {};
  const houseRules = useMemo(
    () => listRequestHouseRules({ rules, checkInTime, checkOutTime }),
    [rules, checkInTime, checkOutTime]
  );
  const houseRulesFingerprint = useMemo(
    () => fingerprintRequestHouseRules({ rules, checkInLabel, checkOutLabel }),
    [rules, checkInLabel, checkOutLabel]
  );
  const houseRulesKey = JSON.stringify([houseRulesFingerprint, ...houseRules]);
  const [shownHouseRulesKey, setShownHouseRulesKey] = useState(houseRulesKey);
  if (shownHouseRulesKey !== houseRulesKey) {
    setShownHouseRulesKey(houseRulesKey);
    setDetails((currentDetails) => ({ ...currentDetails, acceptsHouseRules: false }));
  }
  const [datesProblem, setDatesProblem] = useState("");
  const isSendingRef = useRef(false);
  const quoteView = deriveQuoteView(quoteState);
  const { quote } = quoteState;
  const quoteStay = useCallback(() => requestQuote(selection), [requestQuote, selection]);

  useEffect(() => {
    if (hasStay) {
      void quoteStay();
    }
  }, [hasStay, quoteStay]);

  const send = async () => {
    if (quoteState.status === QUOTE_STATUS.STALE) {
      void quoteStay();
    }
    if (isSendingRef.current || quoteState.status !== QUOTE_STATUS.SUCCESS) {
      return;
    }
    const { guest, message, errors } = validateRequestDetails(details, { hasHouseRules: houseRules.length > 0 });
    if (Object.keys(errors).length > 0) {
      showFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    isSendingRef.current = true;
    const outcome = await submitBookingRequest({
      quote,
      guest,
      message,
      acceptsHouseRules: houseRules.length > 0 && details.acceptsHouseRules,
      houseRulesFingerprint,
      idempotencyScope: readIdempotencyScope(booking, quote),
    });
    isSendingRef.current = false;
    if (outcome?.ok) {
      const { publicBookingRef, checkIn, checkOut } = outcome.result;
      navigate(sentHref, { replace: true, state: { sentRequest: { reference: publicBookingRef, checkIn, checkOut } } });
      return;
    }
    if (outcome?.error) {
      recoverFromSendError(outcome.error, {
        onFieldError: showFieldErrors,
        onDatesTaken: setDatesProblem,
        onRequote: () => void quoteStay(),
        onRecheck: () => markStale(QUOTE_STALE_REASONS.REJECTED),
      });
    }
  };

  if (bookingState.status === BOOKING_REQUEST_STATUS.SUCCESS) {
    return null;
  }

  const contactHref = resolveHostContactHref(model);
  const needsOtherDates = !hasStay || datesProblem || quoteView.datesError || quoteView.guestsError;
  if (needsOtherDates) {
    return (
      <div className={requestStyles.choose}>
        <p className={requestStyles.chooseText} role={datesProblem ? "alert" : undefined}>
          {datesProblem || CHOOSE_DATES_TEXT}
        </p>
        <EliteSitePropertyBookingPanel
          model={model}
          siteId={siteId}
          propertyId={propertyId}
          initialStay={datesProblem ? { checkIn: null, checkOut: null, guests: selection.guests } : stay}
          buildRequestHref={buildRequestHref}
        />
      </div>
    );
  }

  if (quoteView.panelError) {
    return (
      <div className={requestStyles.main}>
        <QuotePanelAlert
          presentation={quoteView.panelError}
          requestId={quoteState.error?.requestId}
          contactHref={contactHref}
          onRetry={quoteStay}
        />
        <div className={requestStyles.links}>
          <PanoramaPageLink href={propertyHref} className={styles.eliteButton}>
            {`Back to ${title}`}
          </PanoramaPageLink>
          {otherPropertiesHref ? (
            <PanoramaPageLink href={otherPropertiesHref} className={styles.eliteCrumbLink}>
              See our other properties
            </PanoramaPageLink>
          ) : null}
        </div>
      </div>
    );
  }

  const sendError = readSendError(bookingState);

  return (
    <div className={requestStyles.layout}>
      <RequestSteps />
      <RequestStaySummary
        model={model}
        title={title}
        selection={selection}
        quoteState={quoteState}
        quoteView={quoteView}
        propertyHref={propertyHref}
        onCheckAgain={quoteStay}
      />
      <div className={requestStyles.main}>
        <h2 className={requestStyles.heading}>Your details</h2>
        {sendError?.scope === SCOPES.QUOTE ? (
          <output className={`${quoteStyles.notice} ${quoteStyles.noticeMessage}`}>{sendError.message}</output>
        ) : null}
        {sendError?.scope === SCOPES.PANEL ? (
          <QuotePanelAlert
            presentation={toAlert(sendError)}
            requestId={bookingState.error?.requestId}
            contactHref={contactHref}
            onRetry={send}
          />
        ) : null}
        {sendError?.hideAction ? null : (
          <EliteSitePropertyRequestForm
            details={details}
            onChange={(field, value) => {
              setDetails((currentDetails) => ({ ...currentDetails, [field]: value }));
              setFieldErrors((currentErrors) => ({ ...currentErrors, [field]: "" }));
            }}
            onSubmit={send}
            houseRules={houseRules}
            isSubmitting={bookingState.status === BOOKING_REQUEST_STATUS.SUBMITTING}
            fieldErrors={fieldErrors}
            errorFocusRequest={errorFocusRequest}
            formError={sendError?.scope === SCOPES.CONTACT ? sendError.message : ""}
          />
        )}
      </div>
    </div>
  );
}

EliteSitePropertyRequestContent.propTypes = {
  model: PropTypes.shape({
    stay: PropTypes.object,
    host: PropTypes.object,
    media: PropTypes.object,
  }).isRequired,
  title: PropTypes.string.isRequired,
  booking: PropTypes.shape({ siteId: PropTypes.string.isRequired, propertyId: PropTypes.string.isRequired }).isRequired,
  stay: PropTypes.shape({ checkIn: PropTypes.string, checkOut: PropTypes.string, guests: PropTypes.number }).isRequired,
  rules: PropTypes.arrayOf(PropTypes.object).isRequired,
  propertyHref: PropTypes.string.isRequired,
  otherPropertiesHref: PropTypes.string.isRequired,
  sentHref: PropTypes.string.isRequired,
  buildRequestHref: PropTypes.func.isRequired,
};
