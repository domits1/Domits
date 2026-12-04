import React, { useRef, useState } from "react";
import { openWebsiteBillingPortal } from "../services/websiteRatePlanService";
import { WebsiteConnectionError, WebsiteSessionExpiredError } from "../../website/services/websiteSession";

const SERVER_MESSAGE_STATUSES = new Set([409, 503]);

const describeBillingFailure = (error, fallbackMessage) => {
  const isLoginFailure = error instanceof WebsiteSessionExpiredError || error instanceof WebsiteConnectionError;
  return isLoginFailure || SERVER_MESSAGE_STATUSES.has(error?.status) ? error.message : fallbackMessage;
};

const WebsiteBillingPortalAction = ({
  copy,
  ratePlan,
  redirectToBillingPortal = (url) => window.location.assign(url),
}) => {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const openingRef = useRef(false);
  const paymentFailed = ratePlan?.status === "PAST_DUE";
  const canManageBilling = ratePlan?.billingPortalAvailable === true;

  if (!paymentFailed && !canManageBilling) return null;

  const openBillingPortal = async () => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    setError("");
    try {
      const result = await openWebsiteBillingPortal();
      if (!result?.url) throw new Error(copy.billingPortalError);
      redirectToBillingPortal(result.url);
    } catch (failure) {
      openingRef.current = false;
      setOpening(false);
      setError(describeBillingFailure(failure, copy.billingPortalError));
    }
  };

  return (
    <>
      {paymentFailed && (
        <p className="website-rate-plan-status">
          {canManageBilling ? copy.paymentFailed : copy.paymentFailedContactSupport}
        </p>
      )}
      {canManageBilling && (
        <button
          className="website-rate-plan-button"
          type="button"
          disabled={opening}
          onClick={() => {
            void openBillingPortal();
          }}>
          {opening ? copy.openingBilling : copy.manageBilling}
        </button>
      )}
      {error && (
        <p className="website-rate-plan-feedback website-rate-plan-feedback--error" role="alert">
          {error}
        </p>
      )}
    </>
  );
};

export default WebsiteBillingPortalAction;
