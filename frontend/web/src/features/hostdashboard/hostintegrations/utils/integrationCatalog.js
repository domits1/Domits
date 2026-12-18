export const INTEGRATION_STATUS = Object.freeze({
  AVAILABLE: "available",
  IN_DEVELOPMENT: "in_development",
  ON_REQUEST: "on_request",
});

export const INTEGRATION_CATEGORY = Object.freeze({
  REVENUE_MANAGEMENT: "revenue_management",
  CHANNEL_MANAGEMENT: "channel_management",
  GUEST_PROTECTION: "guest_protection",
  SMART_LOCKS: "smart_locks",
  GUEST_COMMUNICATION: "guest_communication",
});

export const TALK_TO_SALES_PATH = "/contact";
export const DISTRIBUTION_PATH = "/hostdashboard/distribution";
export const INTEGRATIONS_PATH = "/hostdashboard/integrations-marketplace";
export const SITEMINDER_PATH = `${INTEGRATIONS_PATH}/siteminder`;

const integration = ({ id, name, category, status, link = TALK_TO_SALES_PATH }) =>
  Object.freeze({ id, name, category, status, logo: null, link });

// The booking channels are connected on the Distribution page, so these cards go there instead of to Sales.
const bookingChannel = ({ id, name }) =>
  integration({
    id,
    name,
    category: INTEGRATION_CATEGORY.CHANNEL_MANAGEMENT,
    status: INTEGRATION_STATUS.AVAILABLE,
    link: DISTRIBUTION_PATH,
  });

// The Domits channels (#4322) are shown on the Distribution page too, but every host has them: without Distribution
// access the card goes straight to the page where the host sets it up, and stays Available.
const domitsChannel = ({ id, name, pageWithoutDistribution }) =>
  Object.freeze({ ...bookingChannel({ id, name }), pageWithoutDistribution });

// Distribution is only open to accounts with Channex access (menu entry and route guard). A host without it is sent to
// Sales and the card does not say "Available", so nobody lands on "Distribution isn't available for this account."
export const withDistributionAccess = (catalog, hasAccess) =>
  hasAccess
    ? catalog
    : catalog.map((entry) => {
        if (entry.link !== DISTRIBUTION_PATH) return entry;
        if (entry.pageWithoutDistribution) return Object.freeze({ ...entry, link: entry.pageWithoutDistribution });
        return Object.freeze({ ...entry, status: INTEGRATION_STATUS.ON_REQUEST, link: TALK_TO_SALES_PATH });
      });

export const withSiteMinderSetup = (catalog, isEnabled) =>
  isEnabled
    ? catalog.map((entry) => (entry.id === "siteminder" ? Object.freeze({ ...entry, link: SITEMINDER_PATH }) : entry))
    : catalog;

export const INTEGRATION_CATALOG = Object.freeze([
  integration({
    id: "pricelabs",
    name: "PriceLabs",
    category: INTEGRATION_CATEGORY.REVENUE_MANAGEMENT,
    status: INTEGRATION_STATUS.AVAILABLE,
  }),
  integration({
    id: "channex",
    name: "Channex",
    category: INTEGRATION_CATEGORY.CHANNEL_MANAGEMENT,
    status: INTEGRATION_STATUS.AVAILABLE,
  }),
  integration({
    id: "siteminder",
    name: "SiteMinder",
    category: INTEGRATION_CATEGORY.CHANNEL_MANAGEMENT,
    status: INTEGRATION_STATUS.IN_DEVELOPMENT,
  }),
  domitsChannel({
    id: "domits-ota",
    name: "Domits OTA Booking Channel",
    pageWithoutDistribution: "/hostdashboard/listings",
  }),
  domitsChannel({
    id: "domits-direct",
    name: "Domits Direct Bookings",
    pageWithoutDistribution: "/hostdashboard/website",
  }),
  bookingChannel({ id: "airbnb", name: "Airbnb" }),
  bookingChannel({ id: "bookingcom", name: "Booking.com" }),
  bookingChannel({ id: "vrbo", name: "Vrbo" }),
  bookingChannel({ id: "expedia", name: "Expedia" }),
  bookingChannel({ id: "agoda", name: "Agoda" }),
  bookingChannel({ id: "tripcom", name: "Trip.com" }),
  bookingChannel({ id: "hopperhomes", name: "Hopper Homes" }),
  // Shown on the Distribution page as "Not available yet"; until then the card goes to Sales.
  integration({
    id: "google-vacation-rentals",
    name: "Google Vacation Rentals",
    category: INTEGRATION_CATEGORY.CHANNEL_MANAGEMENT,
    status: INTEGRATION_STATUS.IN_DEVELOPMENT,
  }),
  integration({
    id: "truvi",
    name: "Truvi",
    category: INTEGRATION_CATEGORY.GUEST_PROTECTION,
    status: INTEGRATION_STATUS.IN_DEVELOPMENT,
  }),
  integration({
    id: "remotelock",
    name: "RemoteLock",
    category: INTEGRATION_CATEGORY.SMART_LOCKS,
    status: INTEGRATION_STATUS.IN_DEVELOPMENT,
  }),
  integration({
    id: "whatsapp",
    name: "WhatsApp",
    category: INTEGRATION_CATEGORY.GUEST_COMMUNICATION,
    status: INTEGRATION_STATUS.AVAILABLE,
  }),
]);
