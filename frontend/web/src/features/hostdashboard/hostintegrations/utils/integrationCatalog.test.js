import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import {
  DISTRIBUTION_PATH,
  INTEGRATION_CATALOG,
  INTEGRATION_CATEGORY,
  INTEGRATION_STATUS,
  TALK_TO_SALES_PATH,
  withDistributionAccess,
  withSiteMinderSetup,
  SITEMINDER_PATH,
} from "./integrationCatalog";

const LANGUAGES = { en, nl, de, es };
// Connected on the Distribution page (#122, #4322).
const BOOKING_CHANNELS = ["airbnb", "bookingcom", "vrbo", "expedia", "agoda", "tripcom", "hopperhomes"];
// Every host has these, so they never need Distribution access (#4322).
const DOMITS_CHANNELS = { "domits-ota": "/hostdashboard/listings", "domits-direct": "/hostdashboard/website" };
const STATUSES = Object.values(INTEGRATION_STATUS);
const CATEGORIES = Object.values(INTEGRATION_CATEGORY);

describe("integration catalog", () => {
  test("lists the integrations, with the Domits channels first among the booking channels (#122, #4322)", () => {
    expect(INTEGRATION_CATALOG.map((integration) => integration.id)).toEqual([
      "pricelabs",
      "channex",
      "siteminder",
      "domits-ota",
      "domits-direct",
      "airbnb",
      "bookingcom",
      "vrbo",
      "expedia",
      "agoda",
      "tripcom",
      "hopperhomes",
      "google-vacation-rentals",
      "truvi",
      "remotelock",
      "whatsapp",
    ]);
  });

  test("gives every integration a unique id and a name", () => {
    const ids = INTEGRATION_CATALOG.map((integration) => integration.id);
    expect(new Set(ids).size).toBe(ids.length);
    INTEGRATION_CATALOG.forEach((integration) => {
      expect(integration.id).toMatch(/^[a-z0-9-]+$/);
      expect(integration.name.trim()).not.toBe("");
    });
  });

  test("uses only the public statuses and the known categories", () => {
    INTEGRATION_CATALOG.forEach((integration) => {
      expect(STATUSES).toContain(integration.status);
      expect(CATEGORIES).toContain(integration.category);
    });
  });

  test("shows each status the way Product agreed", () => {
    const statusOf = Object.fromEntries(INTEGRATION_CATALOG.map((integration) => [integration.id, integration.status]));
    expect(statusOf).toEqual({
      pricelabs: INTEGRATION_STATUS.AVAILABLE,
      channex: INTEGRATION_STATUS.AVAILABLE,
      siteminder: INTEGRATION_STATUS.IN_DEVELOPMENT,
      airbnb: INTEGRATION_STATUS.AVAILABLE,
      bookingcom: INTEGRATION_STATUS.AVAILABLE,
      vrbo: INTEGRATION_STATUS.AVAILABLE,
      "domits-ota": INTEGRATION_STATUS.AVAILABLE,
      "domits-direct": INTEGRATION_STATUS.AVAILABLE,
      expedia: INTEGRATION_STATUS.AVAILABLE,
      agoda: INTEGRATION_STATUS.AVAILABLE,
      tripcom: INTEGRATION_STATUS.AVAILABLE,
      hopperhomes: INTEGRATION_STATUS.AVAILABLE,
      "google-vacation-rentals": INTEGRATION_STATUS.IN_DEVELOPMENT,
      truvi: INTEGRATION_STATUS.IN_DEVELOPMENT,
      remotelock: INTEGRATION_STATUS.IN_DEVELOPMENT,
      whatsapp: INTEGRATION_STATUS.AVAILABLE,
    });
  });

  test("sends the booking channels and the Domits channels to the Distribution page", () => {
    expect(DISTRIBUTION_PATH).toBe("/hostdashboard/distribution");
    [...BOOKING_CHANNELS, ...Object.keys(DOMITS_CHANNELS)].forEach((id) =>
      expect(INTEGRATION_CATALOG.find((integration) => integration.id === id).link).toBe(DISTRIBUTION_PATH)
    );
  });

  test("sends every other integration to the Domits contact page, because none has its own connect flow in the catalog", () => {
    expect(TALK_TO_SALES_PATH).toBe("/contact");
    const toDistribution = [...BOOKING_CHANNELS, ...Object.keys(DOMITS_CHANNELS)];
    INTEGRATION_CATALOG.filter((integration) => !toDistribution.includes(integration.id)).forEach(
      (integration) => expect(integration.link).toBe(TALK_TO_SALES_PATH)
    );
  });

  test("keeps the SiteMinder card on Sales while SiteMinder is off", () => {
    expect(withSiteMinderSetup(INTEGRATION_CATALOG, false)).toBe(INTEGRATION_CATALOG);
  });

  test("sends the SiteMinder card to its own page when SiteMinder is on, and changes no other card", () => {
    const catalog = withSiteMinderSetup(INTEGRATION_CATALOG, true);
    const changed = catalog.filter((entry, index) => entry !== INTEGRATION_CATALOG[index]);

    expect(changed).toEqual([expect.objectContaining({ id: "siteminder", link: SITEMINDER_PATH })]);
    expect(changed[0].status).toBe(INTEGRATION_STATUS.IN_DEVELOPMENT);
  });

  test("keeps the booking channels as they are for a host with Distribution access", () => {
    expect(withDistributionAccess(INTEGRATION_CATALOG, true)).toBe(INTEGRATION_CATALOG);
  });

  test("sends the booking channels to Sales, with a status that is not Available, for a host without access", () => {
    const catalog = withDistributionAccess(INTEGRATION_CATALOG, false);

    BOOKING_CHANNELS.forEach((id) => {
      const card = catalog.find((integration) => integration.id === id);
      expect(card.link).toBe(TALK_TO_SALES_PATH);
      expect(card.status).toBe(INTEGRATION_STATUS.ON_REQUEST);
    });
    expect(catalog).toHaveLength(INTEGRATION_CATALOG.length);
    expect(catalog.find((integration) => integration.id === "channex").status).toBe(INTEGRATION_STATUS.AVAILABLE);
  });

  test("keeps the Domits channels Available for a host without access, sending them to their own page", () => {
    const catalog = withDistributionAccess(INTEGRATION_CATALOG, false);

    Object.entries(DOMITS_CHANNELS).forEach(([id, page]) => {
      const card = catalog.find((integration) => integration.id === id);
      expect(card.link).toBe(page);
      expect(card.status).toBe(INTEGRATION_STATUS.AVAILABLE);
    });
  });

  test("has no logo yet, so the card shows the first letter", () => {
    INTEGRATION_CATALOG.forEach((integration) => expect(integration.logo).toBeNull());
  });

  test("cannot be changed at run time", () => {
    expect(Object.isFrozen(INTEGRATION_CATALOG)).toBe(true);
    INTEGRATION_CATALOG.forEach((integration) => expect(Object.isFrozen(integration)).toBe(true));
  });

  test.each(Object.keys(LANGUAGES))("has every text in %s", (language) => {
    const texts = LANGUAGES[language].hostIntegrations;

    STATUSES.forEach((status) => expect(texts.statuses[status]?.trim()).toBeTruthy());
    CATEGORIES.forEach((category) => expect(texts.categories[category]?.trim()).toBeTruthy());
    INTEGRATION_CATALOG.forEach((integration) => expect(texts.descriptions[integration.id]?.trim()).toBeTruthy());
    expect(texts.talkToSales?.trim()).toBeTruthy();
    expect(texts.connect?.trim()).toBeTruthy();
  });
  const keysOf = (value, prefix = "") =>
    Object.entries(value).flatMap(([key, child]) =>
      typeof child === "object" && child !== null ? keysOf(child, `${prefix}${key}.`) : [`${prefix}${key}`]
    );

  test.each(["nl", "de", "es"])(
    "has exactly the same texts in %s as in English, so no label is ever empty",
    (language) => {
      expect(keysOf(LANGUAGES[language].hostIntegrations).sort()).toEqual(keysOf(en.hostIntegrations).sort());
      keysOf(LANGUAGES[language].hostIntegrations).forEach((key) => {
        const text = key.split(".").reduce((node, part) => node[part], LANGUAGES[language].hostIntegrations);
        expect(String(text).trim()).not.toBe("");
      });
    }
  );
});
