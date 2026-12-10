export const SITE_CHECKOUT_FLAG = "DIRECT_BOOKING_SITE_CHECKOUT_ENABLED";
export const STANDALONE_SITE_BOOKING_SOURCE = "STANDALONE_SITE";
export const SITE_CHECKOUT_SESSION_PREFIX = "cs_";

export const isSiteCheckoutEnabled = () => String(process.env[SITE_CHECKOUT_FLAG] || "").trim() === "true";

export const isSiteCheckoutSessionId = (paymentId) =>
  typeof paymentId === "string" && paymentId.startsWith(SITE_CHECKOUT_SESSION_PREFIX);
