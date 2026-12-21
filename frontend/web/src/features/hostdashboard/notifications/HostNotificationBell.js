import React, { useEffect, useState } from "react";
import { getIdToken } from "../../../services/getAccessToken";
import { API_REVIEW_BASE } from "../../review/services/reviewAPI";
import NotificationBell from "./NotificationBell";

const alertTypes = {
  NEW_REVIEW: "review", LOW_RATING: "low", DECLINING_RATING: "declining", RESPONSE_OVERDUE: "overdue",
};
const loadingState = { alerts: [], unreadCount: 0, loading: true, error: false };

function toPreview(alert) {
  const date = new Date(Number(alert.created_at ?? NaN));
  return {
    id: alert.id,
    type: alertTypes[alert.alert_type],
    property: alert.property_id,
    timestamp: Number.isFinite(date.getTime()) ? date.toISOString() : undefined,
    read: alert.status !== "UNREAD",
  };
}

export default function HostNotificationBell({ pathname, language, onOpen }) {
  const [state, setState] = useState(loadingState);

  useEffect(() => {
    let activeRequest;
    const load = async () => {
      activeRequest?.abort();
      activeRequest = new AbortController();
      const { signal } = activeRequest;
      setState(loadingState);

      try {
        const token = await getIdToken();
        if (signal.aborted) return;
        if (!token) throw new Error("Missing session");
        const response = await fetch(`${API_REVIEW_BASE}/reviews/alerts?limit=10`, {
          headers: { Authorization: token },
          signal,
        });
        if (!response.ok) throw new Error("Review alerts request failed");
        const payload = await response.json();
        if (!Array.isArray(payload?.alerts) || !Number.isSafeInteger(payload.unread_count) || payload.unread_count < 0) {
          throw new Error("Invalid review alerts response");
        }
        const alerts = payload.alerts.filter(alert => alert && Object.hasOwn(alertTypes, alert.alert_type)
          && alert.status !== "DISMISSED").map(toPreview);
        if (!signal.aborted) setState({ alerts, unreadCount: payload.unread_count, loading: false, error: false });
      } catch {
        if (!signal.aborted) setState({ ...loadingState, loading: false, error: true });
      }
    };

    void load();
    window.addEventListener("authChanged", load);
    return () => {
      window.removeEventListener("authChanged", load);
      activeRequest?.abort();
    };
  }, []);

  return <NotificationBell key={pathname} {...state} language={language} onOpen={onOpen} />;
}
