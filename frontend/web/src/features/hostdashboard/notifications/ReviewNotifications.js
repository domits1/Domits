import React, { useContext, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { LanguageContext } from "../../../context/LanguageContext";
import { reviewNotificationsCopy } from "./reviewNotificationsCopy";
import { notificationIcons } from "./NotificationBell";
import { notificationCopy } from "./notificationCopy";
import alertStyles from "./Notifications.module.scss";
import reviewStyles from "../../review/styles/HostReviews.module.css";
import styles from "./ReviewNotifications.module.css";

const filters = ["all", "unread", "review", "low", "declining", "overdue"];
const matches = (alert, filter) => filter === "all" || (filter === "unread" ? !alert.read : alert.type === filter);
const formatRating = (rating, locale) => rating.toLocaleString(locale, {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const PAGE_SIZE = 5;
const dateValue = (timestamp) => Date.parse(timestamp) || 0;

// Extends the bell alert shape with optional propertyId, rating, previousRating.
// The caller owns fetching and read status; this page performs no requests.
export default function ReviewNotifications({ alerts = [], loading = false, error = false }) {
  const { language } = useContext(LanguageContext);
  const copy = reviewNotificationsCopy[language] ?? reviewNotificationsCopy.en;
  const bellCopy = notificationCopy[language] ?? notificationCopy.en;
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const list = useRef(null);
  const nextFocus = useRef(null);
  const filtered = alerts.filter((alert) => matches(alert, filter))
    .sort((a, b) => dateValue(b.timestamp) - dateValue(a.timestamp));
  const hasRatings = alerts.some(({ rating }) => Number.isFinite(rating));
  const visible = filtered.slice(0, limit);

  useEffect(() => {
    if (nextFocus.current !== null) {
      list.current?.children[nextFocus.current]?.querySelector("a")?.focus();
      nextFocus.current = null;
    }
  }, [limit]);

  return (
    <section className={`${reviewStyles.page} ${styles.page}`} aria-labelledby="notification-heading"
      aria-busy={loading || undefined}>
      <header className={reviewStyles.pageHeading}>
        <h2 id="notification-heading">{copy.title}</h2>
        <p>{copy.intro}</p>
      </header>
      <Link className={`${styles.action} ${styles.back}`} to="/hostdashboard/reviews">{copy.backToReview}</Link>
      <div className={styles.filters} role="group" aria-label={copy.filterLabel}>
        {filters.map((value) => (
          <button key={value} type="button" aria-pressed={filter === value} onClick={() => {
            setFilter(value);
            setLimit(PAGE_SIZE);
          }}>{copy[value]} ({alerts.filter((alert) => matches(alert, value)).length})</button>
        ))}
      </div>
      {error && <p role="alert">{alerts.length ? copy.partialError : bellCopy.error}</p>}
      {loading ? <p role="status">{bellCopy.loading}</p> : error && alerts.length === 0 ? null :
        filtered.length === 0 ? <p role="status">{alerts.length ? copy.noMatch : copy.empty}</p> : (
          <>
            <ul ref={list} className={styles.list} aria-label={copy.listLabel}>
              {visible.map((alert) => {
                const type = Object.hasOwn(notificationIcons, alert.type) ? alert.type : "review";
                const Icon = notificationIcons[type];
                const validDate = Number.isFinite(Date.parse(alert.timestamp));
                const action = alert.propertyId ? copy.property : copy.reviews;
                return (
                  <li key={alert.id} className={hasRatings ? styles.row : `${styles.row} ${styles.noRatings}`}>
                    <span aria-hidden="true" className={`${alertStyles.icon} ${alertStyles[type]}`}><Icon /></span>
                    <div className={styles.description}>
                      <strong>{bellCopy[type]}</strong><span>{alert.property || copy.unknownProperty}</span><p>{alert.message}</p>
                    </div>
                    {hasRatings && <div className={styles.rating}>
                      {Number.isFinite(alert.rating) ? <>
                        <span>{copy.rating(formatRating(alert.rating, bellCopy.locale))}</span>
                        {alert.type === "declining" && Number.isFinite(alert.previousRating) &&
                          <span>{copy.previous(formatRating(alert.previousRating, bellCopy.locale))}</span>}
                      </> : <span>{copy.noRating}</span>}
                    </div>}
                    <div className={styles.received}>
                      {validDate ? <time dateTime={alert.timestamp}>{new Date(alert.timestamp).toLocaleString(bellCopy.locale)}</time> : <span>{copy.noDate}</span>}
                      <span className={alert.read ? alertStyles.read : alertStyles.unread}>{alert.read ? bellCopy.read : bellCopy.unread}</span>
                    </div>
                    <Link className={styles.action} to={alert.propertyId ?
                      `/hostdashboard/property?ID=${encodeURIComponent(alert.propertyId)}` : "/hostdashboard/reviews"}
                      aria-label={alert.property ? copy.actionLabel(action, alert.property) : action}>
                      {action}<span aria-hidden="true"> ›</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <footer className={styles.footer}>
              <p role="status">{copy.showing(visible.length, filtered.length)}</p>
              {visible.length < filtered.length && <button type="button" onClick={() => {
                nextFocus.current = visible.length;
                setLimit((current) => current + PAGE_SIZE);
              }}>{copy.more}</button>}
            </footer>
          </>
        )}
    </section>
  );
}
