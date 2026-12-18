import React, { useEffect, useState } from "react";
import { fetchPropertySummaries } from "../../guestdashboard/services/propertySummaryService";
import ReviewNotifications from "./ReviewNotifications";
import useReviewAlerts from "./useReviewAlerts";

export default function ReviewNotificationsRoute() {
  const { alerts, loading, error } = useReviewAlerts({ limit: 100, followCursor: true });
  const [summaries, setSummaries] = useState({});

  useEffect(() => {
    let active = true;
    setSummaries({});
    if (alerts.length) {
      fetchPropertySummaries(alerts.map(({ propertyId }) => propertyId)).then((result) => {
        if (active) setSummaries(result);
      });
    }
    return () => { active = false; };
  }, [alerts]);

  const namedAlerts = alerts.map((alert) => {
    const title = summaries[alert.propertyId]?.title;
    return { ...alert, property: title === `Property #${alert.propertyId}` ? undefined : title };
  });
  return <ReviewNotifications alerts={namedAlerts} loading={loading} error={error} />;
}
