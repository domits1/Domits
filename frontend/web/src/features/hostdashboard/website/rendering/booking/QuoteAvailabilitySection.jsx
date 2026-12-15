import React, { useCallback, useEffect, useMemo, useState } from "react";
import PropTypes from "prop-types";
import styles from "./QuoteAvailabilitySection.module.scss";
import QuotePanel from "./QuotePanel";
import { QUOTE_STALE_REASONS, QUOTE_STATUS, useWebsiteQuote } from "./useWebsiteQuote";
import { BOOKING_REQUEST_STATUS, useWebsiteBookingRequest } from "./useWebsiteBookingRequest";
import { resolveQuoteErrorPresentation } from "./quoteErrorCopy";
import { BOOKING_REQUEST_RECOVERY, resolveBookingRequestErrorPresentation } from "./bookingRequestErrorCopy";
import { EMPTY_BOOKING_GUEST, validateBookingGuestContact } from "./bookingRequestContact";
import {
  EMPTY_STAY_RANGE,
  buildStayNightKeys,
  getTodayDateKey,
  quoteMatchesSelection,
  selectStayDate,
} from "./quoteSelection";
import { TemplateAvailabilityCalendar } from "../templates/templateSharedSections";
import { getOrCreateVisitorId } from "../../services/websiteVisitorId";
import { resolveDefaultGuestCount, resolveGuestCapacity, resolveHostContactHref } from "./quoteModel";
import { stayPropType } from "../templates/templatePropTypes";
import {
  REQUEST_DETAIL_MESSAGES,
  fingerprintRequestHouseRules,
  listRequestHouseRules,
} from "../templates/elite/eliteSitePropertyRequestDetails";

const resolveMinimumStay = (model) => {
  const minimumStay = Number(model?.stay?.minimumStay);
  return Number.isFinite(minimumStay) && minimumStay > 0 ? minimumStay : null;
};

const toDateKeyList = (value) => (Array.isArray(value) ? value : []);

const withoutField = (errors, field) =>
  errors?.[field] ? Object.fromEntries(Object.entries(errors).filter(([key]) => key !== field)) : errors;

export default function QuoteAvailabilitySection({
  model,
  siteId,
  variant = "default",
  templateKey = "",
  onSelectTarget = undefined,
  activeTargetId = "",
  buildRequestHref = null,
  initialStay = null,
}) {
  const sessionId = useMemo(() => getOrCreateVisitorId(), []);
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const capacity = resolveGuestCapacity(model);
  const [sessionBlockedDateKeys, setSessionBlockedDateKeys] = useState(() => new Set());
  const blockedDateKeys = useMemo(
    () =>
      new Set([
        ...toDateKeyList(model?.availability?.externalBlockedDates),
        ...toDateKeyList(model?.availability?.unavailableDateKeys),
        ...sessionBlockedDateKeys,
      ]),
    [model?.availability, sessionBlockedDateKeys]
  );

  const [initialSelection] = useState(() => ({
    checkIn: initialStay?.checkIn ?? null,
    checkOut: initialStay?.checkOut ?? null,
    guests: initialStay?.guests ?? resolveDefaultGuestCount(capacity),
  }));
  const [range, setRange] = useState({ checkIn: initialSelection.checkIn, checkOut: initialSelection.checkOut });
  const [guests, setGuests] = useState(initialSelection.guests);
  const [guest, setGuest] = useState(EMPTY_BOOKING_GUEST);
  const [guestErrors, setGuestErrors] = useState({});
  const { checkInLabel, checkOutLabel, checkInTime, checkOutTime } = model?.stay ?? {};
  const houseRules = useMemo(
    () => listRequestHouseRules({ rules: model?.policies?.rules, checkInTime, checkOutTime }),
    [model?.policies?.rules, checkInTime, checkOutTime]
  );
  const houseRulesFingerprint = useMemo(
    () => fingerprintRequestHouseRules({ rules: model?.policies?.rules, checkInLabel, checkOutLabel }),
    [model?.policies?.rules, checkInLabel, checkOutLabel]
  );
  const houseRulesKey = [houseRulesFingerprint, ...houseRules].join("\n");
  const [acceptedHouseRulesKey, setAcceptedHouseRulesKey] = useState(null);
  const acceptsHouseRules = houseRules.length > 0 && acceptedHouseRulesKey === houseRulesKey;
  const { requestQuote, notifySelectionChanged, markStale, ...quoteState } = useWebsiteQuote({ siteId, sessionId });
  const {
    submitBookingRequest,
    reset: resetBookingRequest,
    ...bookingState
  } = useWebsiteBookingRequest({
    siteId,
    sessionId,
  });
  const bookingSucceeded = bookingState.status === BOOKING_REQUEST_STATUS.SUCCESS;
  const isSubmitting = bookingState.status === BOOKING_REQUEST_STATUS.SUBMITTING;
  const hasBookingError = bookingState.status === BOOKING_REQUEST_STATUS.ERROR;
  const isSelectionFrozen = bookingSucceeded || isSubmitting;
  const isQuoteForSelection = quoteMatchesSelection(quoteState.quote, {
    checkIn: range.checkIn,
    checkOut: range.checkOut,
    guests,
  });
  const displayedQuoteState =
    quoteState.status === QUOTE_STATUS.SUCCESS && !isQuoteForSelection
      ? { ...quoteState, status: QUOTE_STATUS.STALE, staleReason: QUOTE_STALE_REASONS.CHANGED }
      : quoteState;

  const handleSelectionChanged = useCallback(() => {
    notifySelectionChanged();
    if (hasBookingError) {
      resetBookingRequest();
    }
  }, [hasBookingError, notifySelectionChanged, resetBookingRequest]);

  const handleSelectDate = useCallback(
    (dateKey) => {
      if (isSelectionFrozen) {
        return;
      }
      const nextRange = selectStayDate({ range, dateKey, blockedDateKeys, todayKey });
      if (nextRange === range) {
        return;
      }
      setRange(nextRange);
      handleSelectionChanged();
    },
    [blockedDateKeys, handleSelectionChanged, isSelectionFrozen, range, todayKey]
  );

  const handleGuestsChange = useCallback(
    (nextGuests) => {
      setGuests(nextGuests);
      handleSelectionChanged();
    },
    [handleSelectionChanged]
  );

  const quoteStay = useCallback(
    async (stay) => {
      const result = await requestQuote(stay);
      if (result?.error && resolveQuoteErrorPresentation(result.error).clearSelection) {
        setRange(EMPTY_STAY_RANGE);
      }
    },
    [requestQuote]
  );

  const handleRequestQuote = useCallback(
    () => quoteStay({ checkIn: range.checkIn, checkOut: range.checkOut, guests }),
    [guests, quoteStay, range.checkIn, range.checkOut]
  );

  useEffect(() => {
    if (initialSelection.checkIn && initialSelection.checkOut) {
      void quoteStay(initialSelection);
    }
  }, [initialSelection, quoteStay]);

  const handleGuestChange = useCallback((field, value) => {
    setGuest((currentGuest) => ({ ...currentGuest, [field]: value }));
    setGuestErrors((currentErrors) => withoutField(currentErrors, field));
  }, []);

  const houseRulesBox = useMemo(
    () => ({
      rules: houseRules,
      accepted: acceptsHouseRules,
      onChange: (accepted) => {
        setAcceptedHouseRulesKey(accepted ? houseRulesKey : null);
        setGuestErrors((currentErrors) => withoutField(currentErrors, "acceptsHouseRules"));
      },
    }),
    [acceptsHouseRules, houseRules, houseRulesKey]
  );

  const handleSubmitBookingRequest = useCallback(async () => {
    const quote = quoteState.quote;
    if (displayedQuoteState.status !== QUOTE_STATUS.SUCCESS || !quote) {
      return;
    }

    const { guest: normalizedGuest, errors: contactErrors } = validateBookingGuestContact(guest);
    const missesHouseRules = houseRules.length > 0 && !acceptsHouseRules;
    const errors = missesHouseRules
      ? { ...contactErrors, acceptsHouseRules: REQUEST_DETAIL_MESSAGES.houseRules }
      : contactErrors;
    setGuestErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    const outcome = await submitBookingRequest({
      quote,
      guest: normalizedGuest,
      acceptsHouseRules,
      houseRulesFingerprint,
    });
    if (!outcome?.error) {
      return;
    }

    const presentation = resolveBookingRequestErrorPresentation(outcome.error);
    if (presentation.blockDates) {
      const takenNightKeys = buildStayNightKeys(range.checkIn, range.checkOut);
      setSessionBlockedDateKeys((currentKeys) => new Set([...currentKeys, ...takenNightKeys]));
    }
    if (presentation.clearSelection) {
      setRange(EMPTY_STAY_RANGE);
      notifySelectionChanged();
    }
    if (presentation.recovery === BOOKING_REQUEST_RECOVERY.REQUOTE) {
      await requestQuote({ checkIn: range.checkIn, checkOut: range.checkOut, guests });
    }
    if (presentation.recovery === BOOKING_REQUEST_RECOVERY.RECHECK) {
      markStale(QUOTE_STALE_REASONS.REJECTED);
    }
  }, [
    acceptsHouseRules,
    houseRulesFingerprint,
    displayedQuoteState.status,
    guest,
    guests,
    houseRules.length,
    markStale,
    notifySelectionChanged,
    quoteState.quote,
    range,
    requestQuote,
    submitBookingRequest,
  ]);

  const selection = useMemo(
    () => ({
      selectable: !isSelectionFrozen,
      checkIn: range.checkIn,
      checkOut: range.checkOut,
      todayKey,
      onSelectDate: handleSelectDate,
    }),
    [handleSelectDate, isSelectionFrozen, range.checkIn, range.checkOut, todayKey]
  );

  return (
    <div className={`${styles.quoteSection} ${variant === "panorama" ? styles.quoteSectionPanorama : ""}`.trim()}>
      <div className={styles.quoteSectionCalendar}>
        <TemplateAvailabilityCalendar
          model={model}
          variant={variant}
          templateKey={templateKey}
          onSelectTarget={onSelectTarget}
          activeTargetId={activeTargetId}
          selection={selection}
        />
      </div>
      <div className={styles.quoteSectionPanel}>
        <QuotePanel
          range={range}
          guests={guests}
          onGuestsChange={handleGuestsChange}
          capacity={capacity}
          minimumStay={resolveMinimumStay(model)}
          quoteState={displayedQuoteState}
          onRequestQuote={handleRequestQuote}
          contactHref={resolveHostContactHref(model)}
          bookingState={bookingState}
          guest={guest}
          guestErrors={guestErrors}
          onGuestChange={handleGuestChange}
          onSubmitBookingRequest={handleSubmitBookingRequest}
          houseRulesBox={houseRulesBox}
          buildRequestHref={buildRequestHref}
        />
      </div>
    </div>
  );
}

QuoteAvailabilitySection.propTypes = {
  model: PropTypes.shape({
    availability: PropTypes.shape({
      externalBlockedDates: PropTypes.arrayOf(PropTypes.string),
      unavailableDateKeys: PropTypes.arrayOf(PropTypes.string),
    }).isRequired,
    calendarSection: PropTypes.shape({}),
    stay: PropTypes.shape({
      guests: PropTypes.number,
      minimumStay: PropTypes.number,
      checkInLabel: PropTypes.string,
      checkOutLabel: PropTypes.string,
      checkInTime: PropTypes.string,
      checkOutTime: PropTypes.string,
    }),
    policies: PropTypes.shape({ rules: PropTypes.arrayOf(PropTypes.object) }),
    host: PropTypes.shape({
      whatsapp: PropTypes.shape({
        isAvailable: PropTypes.bool,
        phoneNumberDigits: PropTypes.string,
      }),
    }),
  }).isRequired,
  siteId: PropTypes.string.isRequired,
  variant: PropTypes.oneOf(["default", "panorama"]),
  templateKey: PropTypes.string,
  onSelectTarget: PropTypes.func,
  activeTargetId: PropTypes.string,
  buildRequestHref: PropTypes.func,
  initialStay: stayPropType,
};
