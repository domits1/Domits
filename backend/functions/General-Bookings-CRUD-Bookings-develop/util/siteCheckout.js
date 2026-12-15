export const SITE_CHECKOUT_FLAG = "DIRECT_BOOKING_SITE_CHECKOUT_ENABLED";
export const SITE_CHECKOUT_ACCOUNTS = "DIRECT_BOOKING_SITE_CHECKOUT_ACCOUNT_IDS";
export const STANDALONE_SITE_BOOKING_SOURCE = "STANDALONE_SITE";
export const SITE_CHECKOUT_SESSION_PREFIX = "cs_";
const EVERY_ACCOUNT = "*";

export const isSiteCheckoutEnabled = () => String(process.env[SITE_CHECKOUT_FLAG] || "").trim() === "true";

export const isSiteCheckoutOnFor = (hostId) => {
  if (!isSiteCheckoutEnabled() || typeof hostId !== "string" || hostId === "") return false;
  const listed = String(process.env[SITE_CHECKOUT_ACCOUNTS] || "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  return listed.includes(EVERY_ACCOUNT) || listed.includes(hostId);
};

export const isSiteCheckoutSessionId = (paymentId) =>
  typeof paymentId === "string" && paymentId.startsWith(SITE_CHECKOUT_SESSION_PREFIX);
