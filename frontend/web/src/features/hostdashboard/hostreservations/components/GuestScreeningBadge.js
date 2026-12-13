import React, { useContext } from "react";
import PropTypes from "prop-types";
import { LanguageContext } from "../../../../context/LanguageContext";
import styles from "../styles/GuestScreening.module.scss";
import { resolveGuestScreening } from "../utils/guestScreeningContent";

const BADGE_CLASS = {
  PASSED: styles.passed,
  FLAGGED: styles.flagged,
  FAILED: styles.failed,
};

const GuestScreeningBadge = ({ screening }) => {
  const { language } = useContext(LanguageContext);
  const content = resolveGuestScreening(screening, language);
  if (!content) {
    return null;
  }
  return <span className={`${styles.badge} ${BADGE_CLASS[content.status] ?? styles.neutral}`}>{content.label}</span>;
};

export const guestScreeningShape = PropTypes.shape({
  status: PropTypes.string.isRequired,
  reason: PropTypes.string,
});

GuestScreeningBadge.propTypes = {
  screening: guestScreeningShape,
};

export default GuestScreeningBadge;
