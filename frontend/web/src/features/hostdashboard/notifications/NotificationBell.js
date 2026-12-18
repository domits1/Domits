import React, { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FiBell, FiStar, FiTrendingDown, FiClock } from "react-icons/fi";
import styles from "./Notifications.module.scss";
import { notificationCopy } from "./notificationCopy";

export const notificationIcons = {
  review: FiStar,
  low: FiStar,
  declining: FiTrendingDown,
  overdue: FiClock,
};

// Alert shape: { id, type, property, message, timestamp (ISO), read }.
export function NotificationDropdown({ id, alerts, loading, error, panelRef, language = "en" }) {
  const copy = notificationCopy[language] ?? notificationCopy.en;
  return (
    <section id={id} ref={panelRef} tabIndex={-1} aria-label={copy.label}
      className={styles.dropdown} aria-busy={loading || undefined}>
      <h2>{copy.title}</h2>
      {loading ? <p role="status">{copy.loading}</p> : error ?
        <p role="alert">{copy.error}</p> :
        alerts.length === 0 ? <p role="status">{copy.empty}</p> : (
          <ul className={styles.list}>
            {alerts.map((alert) => {
              const type = Object.hasOwn(notificationIcons, alert.type) ? alert.type : "review";
              const Icon = notificationIcons[type];
              const date = typeof alert.timestamp === "string" ? new Date(alert.timestamp) : null;
              return (
                <li key={alert.id} className={styles.item}>
                  <span className={`${styles.icon} ${styles[type]}`} aria-hidden="true"><Icon /></span>
                  <div className={styles.content}>
                    <div className={styles.meta}><strong>{copy[type]}</strong>
                      <span className={alert.read ? styles.read : styles.unread}>{alert.read ? copy.read : copy.unread}</span>
                    </div>
                    <span>{alert.property}</span>
                    {alert.message && <p>{alert.message}</p>}
                    {date && Number.isFinite(date.getTime()) && (
                      <time dateTime={alert.timestamp}>{date.toLocaleString(copy.locale)}</time>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      <Link className={styles.viewAll} to="/hostdashboard/review-notifications">{copy.viewAll}</Link>
    </section>
  );
}

export default function NotificationBell({ alerts = [], unreadCount, loading = false, error = false, onOpen, language = "en" }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const bell = useRef(null);
  const panel = useRef(null);
  const id = useId();
  const unread = unreadCount ?? alerts.filter((alert) => !alert.read).length;
  const copy = notificationCopy[language] ?? notificationCopy.en;
  const showCount = !loading && !error;

  useEffect(() => {
    if (!open) return undefined;
    panel.current?.focus();
    const outside = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return (
    <div className={styles.root} ref={root} onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        setOpen(false);
        bell.current?.focus();
      }
    }}>
      <button type="button" ref={bell} className={styles.bell}
        aria-label={showCount ? copy.count(unread) : copy.label} aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}>
        <FiBell aria-hidden="true" />
        {showCount && unread > 0 && <span className={styles.badge} aria-hidden="true">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && <NotificationDropdown id={id} panelRef={panel} alerts={alerts} loading={loading} error={error} language={language} />}
    </div>
  );
}
