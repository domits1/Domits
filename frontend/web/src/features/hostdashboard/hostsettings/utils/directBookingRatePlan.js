export const DIRECT_BOOKING_PLANS = Object.freeze(["essentials", "elite"]);

const BASIS_POINTS_BY_PLAN = Object.freeze({ essentials: 490, elite: 450 });

const basisPointsFor = (plan) =>
  plan === "elite" ? BASIS_POINTS_BY_PLAN.elite : BASIS_POINTS_BY_PLAN.essentials;

export const directBookingRateFor = (plan) => basisPointsFor(plan) / 10_000;

export const calculateDirectBookingCommission = (commissionableAmountCents, plan) => {
  const amountCents = Math.max(0, Math.round(Number(commissionableAmountCents) || 0));
  return Math.round((amountCents * basisPointsFor(plan)) / 10_000);
};
