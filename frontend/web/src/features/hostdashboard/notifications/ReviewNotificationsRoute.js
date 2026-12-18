import React from "react";
import ReviewNotifications from "./ReviewNotifications";
import useReviewAlerts from "./useReviewAlerts";

export default function ReviewNotificationsRoute() {
  const { alerts, loading, error } = useReviewAlerts({ limit: 100, followCursor: true });
  return <ReviewNotifications alerts={alerts} loading={loading} error={error} />;
}
