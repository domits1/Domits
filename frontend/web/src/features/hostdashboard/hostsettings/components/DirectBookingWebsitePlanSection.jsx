import React, { useEffect, useRef, useState } from "react";
import useSettingsTrans from "../hooks/useSettingsTrans";
import {
  changeWebsiteRatePlan,
  getWebsiteRatePlan,
} from "../services/websiteRatePlanService";
import {
  WebsiteConnectionError,
  WebsiteSessionExpiredError,
} from "../../website/services/websiteSession";
import { formatCurrency } from "../utils/formatters";
import WebsiteBillingPortalAction from "./WebsiteBillingPortalAction";
import "../styles/hostSettings.css";

const CHECKOUT_STATUS_PARAM = "websiteCheckout";
const CHECKOUT_POLL_ATTEMPTS = 10;
const CHECKOUT_POLL_INTERVAL_MS = 1500;
const PLAN_CHANGE_NOTICES = Object.freeze({
  downgrade_scheduled: "downgradeScheduled",
  downgraded: "downgradeSuccess",
  upgrade_restored: "restoreSuccess",
  unchanged: "unchanged",
  upgraded: "upgradeSuccess",
});

const getCheckoutStateFromUrl = () => {
  const checkoutState = new URLSearchParams(window.location.search).get(
    CHECKOUT_STATUS_PARAM
  );

  return ["success", "cancelled"].includes(checkoutState) ? checkoutState : "";
};

const isLoginFailure = (error) =>
  error instanceof WebsiteSessionExpiredError ||
  error instanceof WebsiteConnectionError;

const describeFailure = (error, fallbackMessage) =>
  isLoginFailure(error) ? error.message : fallbackMessage;

const CHECKOUT_REFUSAL_STATUSES = new Set([403, 409]);

const describeCheckoutFailure = (error, fallbackMessage) =>
  !isLoginFailure(error) && CHECKOUT_REFUSAL_STATUSES.has(error?.status)
    ? error.message
    : describeFailure(error, fallbackMessage);

const getEssentialsButtonLabel = ({
  changingPlan,
  essentialsIsCurrent,
  eliteDowngradeScheduled,
  copy,
}) => {
  if (changingPlan === "essentials") return copy.processing;
  if (essentialsIsCurrent) return copy.currentPlan;
  if (eliteDowngradeScheduled) return copy.scheduled;
  return copy.switchToEssentials;
};

const getEliteButtonLabel = ({
  changingPlan,
  eliteDowngradeScheduled,
  eliteIsCurrent,
  eliteWithoutSubscription,
  checkoutPending,
  redirectingToCheckout,
  copy,
}) => {
  if (checkoutPending) return copy.processing;
  if (redirectingToCheckout || changingPlan === "elite") return copy.processing;
  if (eliteWithoutSubscription) return copy.currentPlan;
  if (eliteDowngradeScheduled) return copy.restoreElite;
  if (eliteIsCurrent) return copy.currentPlan;
  return copy.upgrade;
};

const EssentialsPlanCard = ({
  copy,
  busy,
  essentialsIsCurrent,
  eliteDowngradeScheduled,
  changingPlan,
  onPlanChange,
}) => (
  <article className="website-rate-plan-card">
    <div className="website-rate-plan-card-header">
      <h3>{copy.essentials}</h3>
      {essentialsIsCurrent && (
        <span className="website-rate-plan-badge">{copy.currentPlan}</span>
      )}
      {eliteDowngradeScheduled && (
        <span className="website-rate-plan-badge website-rate-plan-badge--scheduled">
          {copy.scheduled}
        </span>
      )}
    </div>
    <div className="website-rate-plan-price">
      <strong>{copy.free}</strong>
      <span>{copy.perMonth}</span>
    </div>
    <p className="website-rate-plan-description">{copy.essentialsDescription}</p>
    <h4 className="website-rate-plan-feature-title">
      {copy.essentialsFeaturesTitle}
    </h4>
    <ul className="website-rate-plan-features">
      <li>{copy.featureBasicWebsite}</li>
      <li>{copy.featureBasicCustomization}</li>
    </ul>
    <button
      className="website-rate-plan-button website-rate-plan-button--secondary"
      type="button"
      disabled={busy || essentialsIsCurrent || eliteDowngradeScheduled}
      onClick={() => {
        void onPlanChange("essentials");
      }}
    >
      {getEssentialsButtonLabel({
        changingPlan,
        essentialsIsCurrent,
        eliteDowngradeScheduled,
        copy,
      })}
    </button>
  </article>
);

const ElitePlanCard = ({
  copy,
  busy,
  elitePrice,
  hasConfiguredElitePrice,
  checkoutEnabled,
  currentPlan,
  eliteIsCurrent,
  eliteWithoutSubscription,
  eliteSelfSelectAvailable,
  eliteDowngradeScheduled,
  changingPlan,
  checkoutPending,
  redirectingToCheckout,
  onPlanChange,
}) => (
  <article className="website-rate-plan-card website-rate-plan-card--featured">
    <div className="website-rate-plan-card-header">
      <h3>{copy.elite}</h3>
      {currentPlan === "elite" && (
        <span className="website-rate-plan-badge">{copy.currentPlan}</span>
      )}
    </div>
    <div className="website-rate-plan-price">
      {eliteWithoutSubscription || eliteSelfSelectAvailable ? (
        <strong>{copy.withoutPayment}</strong>
      ) : (
        <>
          <strong>{elitePrice}</strong>
          <span>{copy.perMonthExclVat}</span>
        </>
      )}
    </div>
    <p className="website-rate-plan-description">{copy.eliteDescription}</p>
    <h4 className="website-rate-plan-feature-title">
      {copy.eliteFeaturesTitle}
    </h4>
    <ul className="website-rate-plan-features">
      <li>{copy.featureCustomDomain}</li>
      <li>{copy.featureAdvancedBuilder}</li>
      <li>{copy.featureLocalization}</li>
      <li>{copy.featureGrowthTools}</li>
    </ul>
    <button
      className="website-rate-plan-button"
      type="button"
      disabled={
        busy ||
        eliteIsCurrent ||
        eliteWithoutSubscription ||
        (currentPlan !== "elite" &&
          !eliteSelfSelectAvailable &&
          (!checkoutEnabled || !hasConfiguredElitePrice))
      }
      onClick={() => {
        void onPlanChange("elite");
      }}
    >
      {getEliteButtonLabel({
        changingPlan,
        eliteDowngradeScheduled,
        eliteIsCurrent,
        eliteWithoutSubscription,
        checkoutPending,
        redirectingToCheckout,
        copy,
      })}
    </button>
  </article>
);

const WebsiteRatePlanContent = ({
  copy,
  ratePlan,
  busy,
  essentialsIsCurrent,
  eliteIsCurrent,
  eliteWithoutSubscription,
  eliteSelfSelectAvailable,
  eliteDowngradeScheduled,
  changingPlan,
  checkoutPending,
  redirectingToCheckout,
  elitePrice,
  hasConfiguredElitePrice,
  checkoutEnabled,
  effectiveUntilMessage,
  notice,
  actionError,
  onPlanChange,
}) => (
  <>
    <div className="website-rate-plan-grid">
      <EssentialsPlanCard
        copy={copy}
        busy={busy}
        essentialsIsCurrent={essentialsIsCurrent}
        eliteDowngradeScheduled={eliteDowngradeScheduled}
        changingPlan={changingPlan}
        onPlanChange={onPlanChange}
      />
      <ElitePlanCard
        copy={copy}
        busy={busy}
        elitePrice={elitePrice}
        hasConfiguredElitePrice={hasConfiguredElitePrice}
        checkoutEnabled={checkoutEnabled}
        currentPlan={ratePlan.plan === "elite" ? "elite" : "essentials"}
        eliteIsCurrent={eliteIsCurrent}
        eliteWithoutSubscription={eliteWithoutSubscription}
        eliteSelfSelectAvailable={eliteSelfSelectAvailable}
        eliteDowngradeScheduled={eliteDowngradeScheduled}
        changingPlan={changingPlan}
        checkoutPending={checkoutPending}
        redirectingToCheckout={redirectingToCheckout}
        onPlanChange={onPlanChange}
      />
    </div>

    {ratePlan.status && (
      <p className="website-rate-plan-status">
        {copy.status[ratePlan.status] || ratePlan.status}
      </p>
    )}

    {eliteDowngradeScheduled && effectiveUntilMessage && (
      <p className="website-rate-plan-status">{effectiveUntilMessage}</p>
    )}

    <WebsiteBillingPortalAction copy={copy} ratePlan={ratePlan} />

    {notice && (
      <output className="website-rate-plan-feedback">{notice}</output>
    )}
    {actionError && (
      <p
        className="website-rate-plan-feedback website-rate-plan-feedback--error"
        role="alert"
      >
        {actionError}
      </p>
    )}
  </>
);

const DirectBookingWebsitePlanSection = ({
  redirectToCheckout = (checkoutUrl) => window.location.assign(checkoutUrl),
}) => {
  const { t, language } = useSettingsTrans("ratePlans");
  const copy = t.websitePlan;
  const copyRef = useRef(copy);
  copyRef.current = copy;
  const [ratePlan, setRatePlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadFailure, setLoadFailure] = useState(null);
  const [changingPlan, setChangingPlan] = useState(null);
  const [redirectingToCheckout, setRedirectingToCheckout] = useState(false);
  const [checkoutState] = useState(() => getCheckoutStateFromUrl());
  const [checkoutPending, setCheckoutPending] = useState(
    checkoutState === "success"
  );
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const planChangeRef = useRef(null);

  const currentPlan = ratePlan?.plan === "elite" ? "elite" : "essentials";
  const eliteWithoutSubscription =
    currentPlan === "elite" && ratePlan?.stripeSubscriptionId === null;
  const eliteDowngradeScheduled =
    currentPlan === "elite" && Boolean(ratePlan?.effectiveUntil);
  const eliteSelfSelectAvailable = ratePlan?.eliteSelfSelectAvailable === true;

  useEffect(() => {
    let cancelled = false;

    const delay = (duration) =>
      new Promise((resolve) => window.setTimeout(resolve, duration));

    const cleanCheckoutQuery = () => {
      if (!checkoutState) return;

      const url = new URL(window.location.href);
      url.searchParams.delete(CHECKOUT_STATUS_PARAM);
      url.searchParams.delete("session_id");
      window.history.replaceState(
        window.history.state,
        "",
        `${url.pathname}${url.search}${url.hash}`
      );
    };

    const pollForEliteActivation = async () => {
      let lastFailure = null;
      for (let attempt = 0; attempt < CHECKOUT_POLL_ATTEMPTS; attempt += 1) {
        await delay(CHECKOUT_POLL_INTERVAL_MS);
        if (cancelled) return;

        try {
          const refreshedPlan = await getWebsiteRatePlan();
          if (cancelled) return;

          lastFailure = null;
          setRatePlan(refreshedPlan);
          if (refreshedPlan?.plan === "elite") {
            cleanCheckoutQuery();
            setCheckoutPending(false);
            setNotice(copyRef.current.checkoutSuccess);
            return;
          }
        } catch (error) {
          if (cancelled) return;
          if (error instanceof WebsiteSessionExpiredError) {
            setNotice("");
            setActionError(error.message);
            return;
          }
          lastFailure = error;
        }
      }

      if (!cancelled) {
        setNotice(
          copyRef.current.checkoutStillPending || copyRef.current.checkoutPending
        );
        if (isLoginFailure(lastFailure)) {
          setActionError(lastFailure.message);
        }
      }
    };

    const loadRatePlan = async () => {
      try {
        setLoading(true);
        setLoadFailure(null);

        const result = await getWebsiteRatePlan();
        if (cancelled) return;

        setRatePlan(result);
        if (checkoutState === "cancelled") {
          cleanCheckoutQuery();
          setCheckoutPending(false);
          setNotice(copyRef.current.checkoutCancelled);
        } else if (checkoutState === "success") {
          if (result?.plan === "elite") {
            cleanCheckoutQuery();
            setCheckoutPending(false);
            setNotice(copyRef.current.checkoutSuccess);
          } else {
            setCheckoutPending(true);
            setNotice(copyRef.current.checkoutPending);
            void pollForEliteActivation();
          }
        }
      } catch (error) {
        if (!cancelled) {
          setLoadFailure({ error });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    void loadRatePlan();

    return () => {
      cancelled = true;
    };
  }, [checkoutState]);

  useEffect(
    () => () => {
      planChangeRef.current = null;
    },
    []
  );

  const formatMoney = (amountCents, currency = "EUR") =>
    formatCurrency(Number(amountCents || 0) / 100, currency, language);

  const showServerPlan = async (isCurrentChange, showMessage) => {
    try {
      const serverPlan = await getWebsiteRatePlan();
      if (isCurrentChange()) {
        setRatePlan(serverPlan);
        showMessage();
      }
    } catch (readError) {
      if (isCurrentChange()) {
        setLoadFailure({ error: readError });
      }
    }
  };

  const choosePlanWithoutPayment = async (targetPlan) => {
    if (planChangeRef.current) {
      return;
    }
    const change = { targetPlan };
    planChangeRef.current = change;
    const isCurrentChange = () => planChangeRef.current === change;
    setChangingPlan(targetPlan);
    setActionError("");
    setNotice("");

    try {
      const result = await changeWebsiteRatePlan(targetPlan, { withoutPayment: true });
      if (!isCurrentChange()) {
        return;
      }
      if (result?.action === "checkout_required") {
        await showServerPlan(isCurrentChange, () => setActionError(copy.changeError));
        return;
      }

      const showNotice = () => setNotice(copy[PLAN_CHANGE_NOTICES[result?.action]] || copy.unchanged);
      if (result?.plan) {
        setRatePlan(result.plan);
        showNotice();
        return;
      }
      await showServerPlan(isCurrentChange, showNotice);
    } catch (error) {
      if (!isCurrentChange()) {
        return;
      }
      await showServerPlan(isCurrentChange, () => setActionError(describeFailure(error, copy.changeError)));
    } finally {
      if (isCurrentChange()) {
        planChangeRef.current = null;
        setChangingPlan(null);
      }
    }
  };

  const handlePlanChange = async (targetPlan) => {
    if (loading || changingPlan || redirectingToCheckout || checkoutPending) {
      return;
    }

    if (eliteSelfSelectAvailable) {
      await choosePlanWithoutPayment(targetPlan);
      return;
    }

    const isReactivation = targetPlan === "elite" && eliteDowngradeScheduled;
    setChangingPlan(targetPlan);
    setActionError("");
    setNotice("");

    try {
      const result = await changeWebsiteRatePlan(targetPlan);

      if (result?.action === "checkout_required") {
        if (!result.checkoutUrl) {
          setActionError(copy.checkoutError);
          return;
        }

        setRedirectingToCheckout(true);
        try {
          redirectToCheckout(result.checkoutUrl);
        } catch (error) {
          setRedirectingToCheckout(false);
          throw error;
        }
        return;
      }

      if (result?.plan) {
        setRatePlan(result.plan);
      } else {
        setRatePlan(await getWebsiteRatePlan());
      }

      setNotice(copy[PLAN_CHANGE_NOTICES[result?.action]] || copy.unchanged);
    } catch (error) {
      const startsCheckout = targetPlan === "elite" && !isReactivation;
      setActionError(
        startsCheckout ? describeCheckoutFailure(error, copy.checkoutError) : describeFailure(error, copy.changeError)
      );
    } finally {
      setChangingPlan(null);
    }
  };

  const currency = ratePlan?.currency || "EUR";
  const configuredElitePrice = Number(ratePlan?.elitePriceCents);
  const hasConfiguredElitePrice =
    Number.isFinite(configuredElitePrice) && configuredElitePrice > 0;
  const elitePrice = hasConfiguredElitePrice
    ? formatMoney(configuredElitePrice, currency)
    : copy.priceUnavailable;
  const essentialsIsCurrent = currentPlan === "essentials";
  const eliteIsCurrent = currentPlan === "elite" && !eliteDowngradeScheduled;
  const busy =
    loading ||
    Boolean(changingPlan) ||
    redirectingToCheckout ||
    checkoutPending;

  const endDate = ratePlan?.effectiveUntil
    ? new Date(ratePlan.effectiveUntil)
    : null;
  const formattedEndDate =
    endDate && !Number.isNaN(endDate.getTime())
      ? endDate.toLocaleDateString(language)
      : ratePlan?.effectiveUntil;
  const effectiveUntilMessage = formattedEndDate
    ? copy.effectiveUntil.replace("{date}", formattedEndDate)
    : "";

  return (
    <section className="personal-data-section website-rate-plan-section">
      <h2 className="personal-data-section-title">{copy.sectionTitle}</h2>
      <p className="personal-data-subtitle">
        {eliteSelfSelectAvailable
          ? copy.sectionSubtitleWithoutPayment
          : copy.sectionSubtitle}
      </p>

      {loading && (
        <div className="personal-data-card enterprise-rate-plan-loading">
          {copy.loading}
        </div>
      )}

      {!loading && loadFailure && (
        <div
          className="personal-data-card enterprise-rate-plan-error"
          role="alert"
        >
          {describeFailure(loadFailure.error, copy.loadError)}
        </div>
      )}

      {!loading && !loadFailure && ratePlan && (
        <WebsiteRatePlanContent
          copy={copy}
          ratePlan={ratePlan}
          busy={busy}
          essentialsIsCurrent={essentialsIsCurrent}
          eliteIsCurrent={eliteIsCurrent}
          eliteWithoutSubscription={eliteWithoutSubscription}
          eliteSelfSelectAvailable={eliteSelfSelectAvailable}
          eliteDowngradeScheduled={eliteDowngradeScheduled}
          changingPlan={changingPlan}
          checkoutPending={checkoutPending}
          redirectingToCheckout={redirectingToCheckout}
          elitePrice={elitePrice}
          hasConfiguredElitePrice={hasConfiguredElitePrice}
          checkoutEnabled={ratePlan.checkoutEnabled === true}
          effectiveUntilMessage={effectiveUntilMessage}
          notice={notice}
          actionError={actionError}
          onPlanChange={handlePlanChange}
        />
      )}
    </section>
  );
};

export default DirectBookingWebsitePlanSection;
