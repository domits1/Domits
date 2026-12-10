import React, { useEffect, useState } from "react";
import useSettingsTrans from "../hooks/useSettingsTrans";
import SettingsSubPage from "../components/SettingsSubPage";
import { getWebsiteRatePlan } from "../services/websiteRatePlanService";
import {
  calculateDirectBookingCommission,
  DIRECT_BOOKING_PLANS,
  directBookingRateFor,
} from "../utils/directBookingRatePlan";
import { formatCurrency, formatPercentage } from "../utils/formatters";
import "../styles/hostSettings.css";

const EXAMPLE_NIGHTS_TOTALS_CENTS = [50_000, 100_000, 300_000, 500_000];

const useCurrentPlan = () => {
  const [state, setState] = useState({ plan: null, failed: false });

  useEffect(() => {
    let active = true;
    getWebsiteRatePlan()
      .then((ratePlan) => {
        if (!active) return;
        const plan = DIRECT_BOOKING_PLANS.includes(ratePlan?.plan) ? ratePlan.plan : null;
        setState({ plan, failed: plan === null });
      })
      .catch(() => {
        if (active) setState({ plan: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, []);

  return state;
};

const HostSettingsDirectBookingRatePlan = () => {
  const { hub, t, language } = useSettingsTrans("ratePlans");
  const directBooking = t.directBooking;
  const { plan, failed } = useCurrentPlan();
  const planNames = { essentials: directBooking.essentials, elite: directBooking.elite };

  const formatMoney = (amountCents, currency = "EUR") =>
    formatCurrency(Number(amountCents || 0) / 100, currency, language);

  const formatRate = (rate) => formatPercentage(rate, language);

  return (
    <SettingsSubPage
      hubLabel={hub.breadcrumb}
      breadcrumb={directBooking.breadcrumb}
      title={directBooking.title}
      subtitle={directBooking.subtitle}
    >
      <section className="personal-data-section">
        <div className="direct-booking-plan-card">
          <div className="direct-booking-plan-header">
            <div>
              <span className="direct-booking-plan-eyebrow">
                {directBooking.yourRate}
              </span>
              {plan && (
                <>
                  <h2>{`${formatRate(directBookingRateFor(plan))} ${directBooking.perReservation}`}</h2>
                  <p>{`${directBooking.yourPlan}: ${planNames[plan]}`}</p>
                </>
              )}
              {!plan && !failed && <p>{directBooking.rateLoading}</p>}
              {failed && <p role="alert">{directBooking.rateLoadError}</p>}
            </div>
          </div>

          <div className="direct-booking-plan-divider" />

          <div className="direct-booking-plan-grid">
            <div className="direct-booking-stat">
              <span className="direct-booking-stat-label">
                {directBooking.paidBy}
              </span>
              <strong className="direct-booking-stat-value">
                {directBooking.host}
              </strong>
              <span className="direct-booking-stat-description">
                {directBooking.commissionDescription}
              </span>
            </div>
            <div className="direct-booking-stat">
              <span className="direct-booking-stat-label">
                {directBooking.stripeCosts}
              </span>
              <strong className="direct-booking-stat-value">
                {directBooking.stripeCostsIncluded}
              </strong>
              <span className="direct-booking-stat-description">
                {directBooking.stripeCostsDescription}
              </span>
            </div>
            <div className="direct-booking-stat">
              <span className="direct-booking-stat-label">
                {directBooking.propertyFee}
              </span>
              <strong className="direct-booking-stat-value">
                {formatMoney(0)}
              </strong>
              <span className="direct-booking-stat-description">
                {directBooking.noFixedFee}
              </span>
            </div>
            <div className="direct-booking-stat">
              <span className="direct-booking-stat-label">
                {directBooking.guestDomitsFee}
              </span>
              <strong className="direct-booking-stat-value">
                {formatMoney(0)}
              </strong>
              <span className="direct-booking-stat-description">
                {directBooking.commissionDescription}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="personal-data-section">
        <h2 className="personal-data-section-title">{directBooking.commission}</h2>
        <ul
          className="direct-booking-formula-card direct-booking-plan-rates"
          aria-label={directBooking.ratePerPlan}
        >
          {DIRECT_BOOKING_PLANS.map((option) => (
            <li className="direct-booking-rate" key={option}>
              <span className="direct-booking-rate-label">
                {planNames[option]}
              </span>
              {option === plan && (
                <span className="website-rate-plan-badge">{directBooking.yourPlan}</span>
              )}
              <strong>{formatRate(directBookingRateFor(option))}</strong>
              <span>{directBooking.perReservation}</span>
            </li>
          ))}
        </ul>
        <div className="direct-booking-formula">
          {directBooking.commissionFormula}
        </div>
        <div className="direct-booking-note">
          {directBooking.commissionableBase}
        </div>
      </section>

      {plan && (
        <section className="personal-data-section">
          <h2 className="personal-data-section-title">
            {directBooking.reservationRevenue}
          </h2>
          <p className="personal-data-subtitle">
            {directBooking.reservationRevenueDescription}
          </p>
          <div className="direct-booking-examples">
            {EXAMPLE_NIGHTS_TOTALS_CENTS.map((amountCents) => (
              <div className="direct-booking-example" key={amountCents}>
                <span className="direct-booking-example-label">
                  {directBooking.reservationValue}
                </span>
                <span className="direct-booking-example-value">
                  {formatMoney(amountCents)}
                </span>
                <span className="direct-booking-example-fee">
                  {`${directBooking.domitsHostFee}: ${formatMoney(
                    calculateDirectBookingCommission(amountCents, plan)
                  )}`}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="personal-data-section">
        <h2 className="personal-data-section-title">{directBooking.billing}</h2>
        <p className="personal-data-subtitle">
          {directBooking.billingDescription}
        </p>
        <div className="direct-booking-empty">
          <strong>{directBooking.billingHistory}</strong>
          <span>{directBooking.billingHistoryEmpty}</span>
        </div>
      </section>

      <section className="personal-data-section">
        <div className="direct-booking-empty">
          <strong>{directBooking.billingContact}</strong>
          <span>{directBooking.billingContactEmpty}</span>
        </div>
      </section>
    </SettingsSubPage>
  );
};

export default HostSettingsDirectBookingRatePlan;
