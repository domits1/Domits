import PropTypes from "prop-types";
import { toast } from "react-toastify";
import styles from "../../../styles/sass/hostdashboard/hostreservations.module.scss";

const describeDeclinedOverlaps = (declinedCount) => {
  if (declinedCount < 1) return "";
  const suffix = declinedCount > 1 ? "s were" : " was";
  return ` ${declinedCount} other overlapping request${suffix} automatically declined.`;
};

const PaymentLinkCloseButton = ({ closeToast }) => (
  <button type="button" className={styles.toastCloseButton} onClick={closeToast}>
    Close
  </button>
);

PaymentLinkCloseButton.propTypes = {
  closeToast: PropTypes.func.isRequired,
};

export const notifyAccepted = (result) => {
  const declinedCount = Number(result?.declinedCount || 0);
  const paymentLink = result?.paymentLink;
  if (paymentLink?.emailed === false && paymentLink.url) {
    toast.warning(
      "Request accepted, but the payment link could not be emailed. " +
        `Send this link to the guest: ${paymentLink.url}${describeDeclinedOverlaps(declinedCount)}`,
      { autoClose: false, closeOnClick: false, draggable: false, closeButton: PaymentLinkCloseButton }
    );
    return;
  }
  const emailedSentence = paymentLink?.emailed === true ? " The payment link was emailed to the guest." : "";
  toast.success(`Request accepted.${describeDeclinedOverlaps(declinedCount)}${emailedSentence}`);
};

const GENERIC_UPDATE_FAILURE = "Failed to update request status.";

const readServerMessage = (body) => {
  const message = typeof body === "string" ? body : body?.message;
  return typeof message === "string" ? message.trim() : "";
};

export const describeUpdateFailure = (error, fallback = GENERIC_UPDATE_FAILURE) => {
  const status = Number(error?.status);
  const serverMessage = readServerMessage(error?.response);
  const isClientError = status >= 400 && status < 500;
  return isClientError && serverMessage ? serverMessage : fallback;
};
