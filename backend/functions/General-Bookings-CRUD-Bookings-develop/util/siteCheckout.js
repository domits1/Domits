export const SITE_CHECKOUT_FLAG = "DIRECT_BOOKING_SITE_CHECKOUT_ENABLED";

export const isSiteCheckoutEnabled = () => String(process.env[SITE_CHECKOUT_FLAG] || "").trim() === "true";
