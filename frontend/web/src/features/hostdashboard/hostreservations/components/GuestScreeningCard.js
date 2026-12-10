import React, { useContext } from "react";
import { LanguageContext } from "../../../../context/LanguageContext";
import detailStyles from "../../HostReservationDetails.module.css";
import styles from "../styles/GuestScreening.module.scss";
import { resolveGuestScreening } from "../utils/guestScreeningContent";
import GuestScreeningBadge, { guestScreeningShape } from "./GuestScreeningBadge";

const TITLE_ID = "guest-screening-title";

const GuestScreeningCard = ({ screening }) => {
  const { language } = useContext(LanguageContext);
  const content = resolveGuestScreening(screening, language);
  if (!content) {
    return null;
  }

  const { t, text, nextStep } = content;
  return (
    <section className={detailStyles.card} aria-labelledby={TITLE_ID}>
      <div className={styles.header}>
        <h2 id={TITLE_ID} className={styles.title}>
          {t.title}
        </h2>
        <GuestScreeningBadge screening={screening} />
      </div>
      <p className={styles.text}>{text}</p>
      {screening.reason ? (
        <dl className={styles.reason}>
          <dt>{t.reasonLabel}</dt>
          <dd>{screening.reason}</dd>
        </dl>
      ) : null}
      {nextStep ? <p className={styles.text}>{nextStep}</p> : null}
    </section>
  );
};

GuestScreeningCard.propTypes = {
  screening: guestScreeningShape,
};

export default GuestScreeningCard;
