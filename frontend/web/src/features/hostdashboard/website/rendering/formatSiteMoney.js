const DEFAULT_CURRENCY = "EUR";

const buildFormat = (currency, fractionDigits) =>
  new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });

export const formatSiteMoney = (amountMinor, currency = DEFAULT_CURRENCY) => {
  if (typeof amountMinor !== "number" || !Number.isFinite(amountMinor)) {
    return "";
  }
  const currencyCode = String(currency || "").trim().toUpperCase() || DEFAULT_CURRENCY;
  const { maximumFractionDigits } = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currencyCode,
  }).resolvedOptions();
  const amount = amountMinor / 10 ** maximumFractionDigits;
  return buildFormat(currencyCode, Number.isInteger(amount) ? 0 : maximumFractionDigits).format(amount);
};
