import React, { useRef, useState } from "react";
import PropTypes from "prop-types";
import styles from "../../HostReservationDetails.module.css";
import { updateInquiryStatus } from "../../services/reservationService.js";
import { getAccessToken } from "../../../../services/getAccessToken.js";
import {
  CANCEL_WEBSITE_BOOKING,
  describeCancelFailure,
  isConfirmedCancel,
  waitForCancelAnswer,
} from "../utils/websiteBookingCancel.js";

export default function WebsiteBookingCancelCard({ bookingId, isPaid, amountLabel, onCancelled, t }) {
  const [isConfirming, setIsConfirming] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [error, setError] = useState("");
  const isRequestInFlight = useRef(false);

  const closeConfirm = () => {
    setIsConfirming(false);
    setError("");
  };

  const cancelBooking = async () => {
    if (isRequestInFlight.current) return;
    const token = getAccessToken();
    if (!token) {
      setError(t.signedOut);
      return;
    }
    isRequestInFlight.current = true;
    setIsCancelling(true);
    setError("");
    try {
      const result = await waitForCancelAnswer(updateInquiryStatus(bookingId, CANCEL_WEBSITE_BOOKING, token));
      if (isConfirmedCancel(result)) {
        setIsConfirming(false);
        onCancelled(result);
      } else {
        setError(t.unconfirmed);
      }
    } catch (cancelError) {
      setError(describeCancelFailure(cancelError, t));
    } finally {
      isRequestInFlight.current = false;
      setIsCancelling(false);
    }
  };

  return (
    <>
      <div className={`${styles.card} ${styles.requestActionsCard}`}>
        <div className={styles.blockHeader}>
          <span>{t.title}</span>
        </div>
        <p className={styles.requestActionsSubtitle}>{isPaid ? t.subtitlePaid : t.subtitleUnpaid}</p>
        <div className={styles.requestActionsGrid}>
          <button
            type="button"
            className={`${styles.requestActionButton} ${styles.requestActionDecline}`}
            onClick={() => setIsConfirming(true)}>
            {t.button}
          </button>
        </div>
      </div>

      {isConfirming ? (
        <div className={styles.modalOverlay}>
          <div className={styles.modalBox}>
            <h3 className={styles.modalTitle}>{t.confirmTitle}</h3>
            <p className={styles.modalText}>
              {isPaid ? t.confirmPaid.replace("{amount}", amountLabel) : t.confirmUnpaid}
            </p>
            {error ? (
              <p className={styles.modalError} role="alert">
                {error}
              </p>
            ) : null}
            <div className={styles.modalActions}>
              <button
                type="button"
                className={`${styles.requestActionButton} ${styles.requestActionDecline}`}
                onClick={cancelBooking}
                disabled={isCancelling}>
                {isCancelling ? t.cancelling : t.button}
              </button>
              <button
                type="button"
                className={`${styles.requestActionButton} ${styles.secondaryActionBtn}`}
                onClick={closeConfirm}
                disabled={isCancelling}>
                {t.keep}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

WebsiteBookingCancelCard.propTypes = {
  bookingId: PropTypes.string.isRequired,
  isPaid: PropTypes.bool.isRequired,
  amountLabel: PropTypes.string.isRequired,
  onCancelled: PropTypes.func.isRequired,
  t: PropTypes.shape({
    title: PropTypes.string.isRequired,
    subtitlePaid: PropTypes.string.isRequired,
    subtitleUnpaid: PropTypes.string.isRequired,
    button: PropTypes.string.isRequired,
    cancelling: PropTypes.string.isRequired,
    confirmTitle: PropTypes.string.isRequired,
    confirmPaid: PropTypes.string.isRequired,
    confirmUnpaid: PropTypes.string.isRequired,
    keep: PropTypes.string.isRequired,
    failed: PropTypes.string.isRequired,
    unconfirmed: PropTypes.string.isRequired,
    signedOut: PropTypes.string.isRequired,
  }).isRequired,
};
