import React from "react";
import NotificationBell from "./NotificationBell";
import useReviewAlerts from "./useReviewAlerts";

export default function HostNotificationBell({ pathname, language, onOpen }) {
  const state = useReviewAlerts({ limit: 10 });
  return <NotificationBell key={pathname} {...state} language={language} onOpen={onOpen} />;
}
