import { useEffect, useState } from "react";
import { getIdToken } from "../../../services/getAccessToken";
import { API_REVIEW_BASE } from "../../review/services/reviewAPI";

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
    propertyId: alert.property_id,
    timestamp: Number.isFinite(date.getTime()) ? date.toISOString() : undefined,
    read: alert.status !== "UNREAD",
  };
}

export default function useReviewAlerts({ limit, followCursor = false }) {
  const [state, setState] = useState(loadingState);

  useEffect(() => {
    let activeRequest;
    const load = async () => {
      activeRequest?.abort();
      activeRequest = new AbortController();
      const { signal } = activeRequest;
      setState(loadingState);

      const alerts = [];
      let unreadCount = 0;
      try {
        const token = await getIdToken();
        if (signal.aborted) return;
        if (!token) throw new Error("Missing session");
        const seenCursors = new Set();
        let cursor;
        let firstPage = true;
        do {
          const query = new URLSearchParams({ limit });
          if (cursor) query.set("cursor", cursor);
          const response = await fetch(`${API_REVIEW_BASE}/reviews/alerts?${query}`, {
            headers: { Authorization: token },
            signal,
          });
          if (!response.ok) throw new Error("Review alerts request failed");
          const payload = await response.json();
          if (signal.aborted) return;
          if (!Array.isArray(payload?.alerts) || !Number.isSafeInteger(payload.unread_count) || payload.unread_count < 0) {
            throw new Error("Invalid review alerts response");
          }
          if (firstPage) unreadCount = payload.unread_count;
          firstPage = false;
          alerts.push(...payload.alerts.filter(alert => alert && Object.hasOwn(alertTypes, alert.alert_type)
            && alert.status !== "DISMISSED").map(toPreview));
          cursor = followCursor ? payload.next_cursor : null;
          if (cursor && (typeof cursor !== "string" || seenCursors.has(cursor))) {
            throw new Error("Invalid review alerts cursor");
          }
          if (cursor) seenCursors.add(cursor);
        } while (cursor);
        setState({ alerts, unreadCount, loading: false, error: false });
      } catch {
        if (!signal.aborted) setState({ alerts, unreadCount, loading: false, error: true });
      }
    };

    void load();
    window.addEventListener("authChanged", load);
    return () => {
      window.removeEventListener("authChanged", load);
      activeRequest?.abort();
    };
  }, [limit, followCursor]);

  return state;
}
