export const ELITE_WEBSITE_PLAN = "elite";

export const DIRECT_BOOKING_COMMISSION_BASIS_POINTS = Object.freeze({ essentials: 490, elite: 450 });

const toCommissionableCents = (value) => {
  const cents = value === null || value === undefined || value === "" ? Number.NaN : Number(value);
  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new RangeError("The commissionable amount must be a whole, non-negative number of cents.");
  }
  return cents;
};

export const directBookingCommission = ({ plan, commissionableCents }) => {
  const cents = toCommissionableCents(commissionableCents);
  const basisPoints =
    plan === ELITE_WEBSITE_PLAN
      ? DIRECT_BOOKING_COMMISSION_BASIS_POINTS.elite
      : DIRECT_BOOKING_COMMISSION_BASIS_POINTS.essentials;
  return {
    rate: (basisPoints / 10000).toFixed(4),
    commissionableCents: cents,
    amountCents: Math.floor((cents * basisPoints + 5000) / 10000),
  };
};
