export const ELITE_WEBSITE_PLAN = "elite";

export const DIRECT_BOOKING_COMMISSION_BASIS_POINTS = Object.freeze({ essentials: 490, elite: 450 });

const toCommissionableCents = (value) => {
  const isDigits = typeof value === "string" && /^\d+$/.test(value);
  const cents = typeof value === "number" ? value : isDigits ? Number(value) : Number.NaN;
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
    amountCents: Number((BigInt(cents) * BigInt(basisPoints) + 5000n) / 10000n),
  };
};
