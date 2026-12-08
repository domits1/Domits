export const STANDALONE_SITE_BOOKING_SOURCE = "STANDALONE_SITE";

export const DIRECT_BOOKING_COMMISSION_TIERS = Object.freeze([
  { maxRevenueCents: 24_999_999, rateBasisPoints: 490 },
  { maxRevenueCents: 99_999_999, rateBasisPoints: 450 },
  { maxRevenueCents: 499_999_999, rateBasisPoints: 390 },
  { maxRevenueCents: null, rateBasisPoints: null, enterprise: true },
]);

const normalizeCents = (value, fieldName) => {
  let cents;
  if (typeof value === "number") {
    cents = value;
  } else if (typeof value === "string" && /^\d+$/.test(value)) {
    cents = Number(value);
  } else {
    throw new TypeError(`${fieldName} must be a non-negative safe integer number of cents.`);
  }

  if (!Number.isSafeInteger(cents) || cents < 0) {
    throw new TypeError(`${fieldName} must be a non-negative safe integer number of cents.`);
  }
  return cents;
};

const calculateCommissionCents = (accommodationCents, rateBasisPoints) => {
  const rounded = (BigInt(accommodationCents) * BigInt(rateBasisPoints) + 5_000n) / 10_000n;
  const amount = Number(rounded);
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError("The commission amount exceeds the safe integer range.");
  }
  return amount;
};

export const calculateDirectBookingCommission = ({
  annualRevenueBeforeBookingCents,
  commissionableAccommodationCents,
}) => {
  const annualRevenueBeforeBooking = normalizeCents(
    annualRevenueBeforeBookingCents,
    "annualRevenueBeforeBookingCents"
  );
  const commissionableAmount = normalizeCents(
    commissionableAccommodationCents,
    "commissionableAccommodationCents"
  );
  if (commissionableAmount === 0) {
    throw new RangeError("A direct booking must have a positive commissionable accommodation amount.");
  }

  const annualRevenueCents = annualRevenueBeforeBooking + commissionableAmount;
  if (!Number.isSafeInteger(annualRevenueCents)) {
    throw new RangeError("Annual Direct Booking revenue exceeds the safe integer range.");
  }

  const tier = DIRECT_BOOKING_COMMISSION_TIERS.find(
    (candidate) =>
      candidate.maxRevenueCents === null || annualRevenueCents <= candidate.maxRevenueCents
  );

  if (!tier || tier.enterprise || !Number.isInteger(tier.rateBasisPoints)) {
    const error = new Error(
      "Annual Direct Booking revenue exceeds €4,999,999.99. A custom Enterprise commission rate is required."
    );
    error.code = "DIRECT_BOOKING_ENTERPRISE_RATE_REQUIRED";
    error.statusCode = 409;
    throw error;
  }

  return {
    rateBasisPoints: tier.rateBasisPoints,
    rate: tier.rateBasisPoints / 10_000,
    commissionAmountCents: calculateCommissionCents(commissionableAmount, tier.rateBasisPoints),
    annualRevenueCents,
  };
};
