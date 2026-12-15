import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import WebsiteSiteRoute from "../WebsiteSiteRoute";

jest.mock("../services/websitePublicSiteService", () => ({
  ...jest.requireActual("../services/websitePublicSiteService"),
  fetchPublicWebsiteRenderModel: jest.fn(),
}));
jest.mock("../services/websitePropertyService", () => ({
  enrichWebsitePropertyDetails: async (propertySnapshot) => propertySnapshot,
}));
jest.mock("../analytics/websiteAnalyticsService", () => ({
  recordPublicWebsiteAnalyticsEventSafely: async () => {},
}));

const { fetchPublicWebsiteRenderModel } = jest.requireMock("../services/websitePublicSiteService");

const SITE_ID = renderPayload.site.id;
const SLUG = "wellness-villa-bisous";
const TITLE = "Wellness Villa Bisous";
const NOT_FOUND_TEXT = "The page you were looking for does not exist or has been removed";
const STAY_QUERY = "checkIn=2099-01-10&checkOut=2099-01-14&guests=3";
const REQUEST_URL = `/properties/${SLUG}/request?${STAY_QUERY}`;
const LIVE_BASE = `/website-live/${renderPayload.domain.domain}`;
const ESSENTIALS_PAYLOAD = { ...renderPayload, domain: { ...renderPayload.domain, domain: "localhost" } };
const ELITE_PAYLOAD = { ...ESSENTIALS_PAYLOAD, allowsEliteSiteFeatures: true };
const ELITE_WITH_PAGES_PAYLOAD = {
  ...ELITE_PAYLOAD,
  contentOverrides: { ...renderPayload.contentOverrides, sitePages: { gallery: { enabled: true } } },
};

const answer = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) });
const quoteFor = ({ checkIn, checkOut, guests }) =>
  answer(200, {
    quoteId: "quote-1",
    checkIn,
    checkOut,
    nights: (Date.parse(checkOut) - Date.parse(checkIn)) / 86_400_000,
    guestCount: guests,
    priceBreakdown: { currency: "EUR", nightlyBaseTotal: 80000, cleaningFee: 0, total: 80000 },
    expiresAt: "2099-01-01T10:00:00.000Z",
    quoteToken: "token-1",
  });
const SENT = answer(201, {
  publicBookingRef: "DBW-7KQ2M",
  status: "REQUESTED",
  siteId: SITE_ID,
  checkIn: "2099-01-10",
  checkOut: "2099-01-14",
  guests: 3,
  total: 80000,
  currency: "EUR",
});

function LocationProbe() {
  const { pathname, search, hash } = useLocation();
  return <span data-testid="location">{`${pathname}${search}${hash}`}</span>;
}

const renderSiteAt = (url, payload) => {
  fetchPublicWebsiteRenderModel.mockResolvedValue(payload);
  globalThis.history.replaceState(null, "", url);
  return render(
    <MemoryRouter initialEntries={[url]}>
      <LocationProbe />
      <Routes>
        <Route path="/website-live/:domain/*" element={<WebsiteSiteRoute />} />
        <Route path="/*" element={<WebsiteSiteRoute />} />
      </Routes>
    </MemoryRouter>
  );
};

const callsTo = (ending) => globalThis.fetch.mock.calls.filter(([url]) => String(url).endsWith(ending));
const quoteBodies = () => callsTo("/quote").map(([, options]) => JSON.parse(options.body));
const readHeading = () => document.querySelector("[data-panorama-page-header] h1")?.textContent;
const readLocation = () => screen.getByTestId("location").textContent;
const nextMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1);
const monthLabel = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(nextMonth);
const checkStayOnHomePage = async () => {
  await screen.findByRole("button", { name: "Show next months" }, { timeout: 5000 });
  fireEvent.click(screen.getByRole("button", { name: `${monthLabel} 1, Available` }));
  fireEvent.click(screen.getByRole("button", { name: `${monthLabel} 4, Available` }));
  fireEvent.click(screen.getByRole("button", { name: "Check availability" }));
};
const readCrumbs = () => document.querySelector("[data-panorama-page-header] p").textContent;
const readMenuItems = () =>
  Array.from(document.querySelector(".templateTopBarNav").children).map((item) => [
    item.textContent,
    item.getAttribute("href"),
  ]);
const fillIn = (fields) =>
  Object.entries(fields).forEach(([label, value]) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  );

beforeEach(() => {
  globalThis.localStorage.clear();
  jest.spyOn(globalThis, "scrollTo").mockImplementation(() => {});
  globalThis.fetch = jest.fn(async (url, options) =>
    String(url).endsWith("/bookings") ? SENT : quoteFor(JSON.parse(options.body))
  );
});

afterEach(() => {
  jest.restoreAllMocks();
  delete globalThis.fetch;
});

describe("the request and sent pages of an Elite website with one property", () => {
  it("asks the details in three steps, quotes the stay as the main property and follows the sent request", async () => {
    renderSiteAt(REQUEST_URL, ELITE_PAYLOAD);

    await screen.findByText("Total");
    expect(readHeading()).toBe("Request to book");
    const steps = within(screen.getByRole("list", { name: "How booking works" })).getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual(["1Your details", "2Host confirms", "3You pay"]);
    expect(quoteBodies()).toEqual([
      expect.objectContaining({ siteId: SITE_ID, checkIn: "2099-01-10", checkOut: "2099-01-14", guests: 3 }),
    ]);
    expect(quoteBodies()[0]).not.toHaveProperty("propertyId");

    fillIn({
      "First name": "Ana",
      "Last name (optional)": "Silva",
      "Email address": "ana@example.com",
      "Phone (optional)": "+31 6 1234 5678",
      "Message to the host (optional)": "We arrive late.",
    });
    fireEvent.click(screen.getByLabelText("I have read the house rules and accept them."));
    fireEvent.click(screen.getByRole("button", { name: "Request to book" }));

    expect(await screen.findByText("DBW-7KQ2M")).toBeInTheDocument();
    expect(readHeading()).toBe("Your request has been sent");
    expect(readLocation()).toBe(`/properties/${SLUG}/sent`);
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    const [[sendUrl, sendOptions]] = callsTo("/bookings");
    expect(sendUrl).toContain(`/public/sites/${SITE_ID}/bookings`);
    expect(JSON.parse(sendOptions.body)).toEqual(
      expect.objectContaining({
        quoteToken: "token-1",
        guest: { name: "Ana Silva", email: "ana@example.com", phone: "+31 6 1234 5678" },
        message: "We arrive late.",
        acceptsHouseRules: true,
      })
    );
    expect(JSON.parse(sendOptions.body)).not.toHaveProperty("propertyId");
  });

  it("takes the stay back to the quote panel of the home page, which quotes it again", async () => {
    renderSiteAt(REQUEST_URL, ELITE_PAYLOAD);
    await screen.findByText("Total");
    globalThis.scrollTo.mockClear();

    fireEvent.click(screen.getByRole("link", { name: "Change dates or guests" }));

    expect(readLocation()).toBe(`/?${STAY_QUERY}#availability`);
    expect(await screen.findByRole("link", { name: "Request to book" })).toHaveAttribute("href", REQUEST_URL);
    expect(quoteBodies()).toHaveLength(2);
    expect(quoteBodies()[1]).toEqual(
      expect.objectContaining({ checkIn: "2099-01-10", checkOut: "2099-01-14", guests: 3 })
    );
    expect(globalThis.scrollTo).toHaveBeenCalledWith(expect.objectContaining({ behavior: expect.any(String) }));
  });

  it("names the home page in the menu and the path of the request page", async () => {
    renderSiteAt(REQUEST_URL, ELITE_PAYLOAD);

    await screen.findByText("Total");
    expect(readMenuItems()).toEqual([["Home", "/"]]);
    expect(readCrumbs()).toBe(`Home / ${TITLE}`);
  });

  it("leads back to the home page alone when the property cannot be booked", async () => {
    globalThis.fetch = jest.fn(async () => answer(404, { error: { code: "property_not_found", message: "" } }));
    renderSiteAt(REQUEST_URL, ELITE_PAYLOAD);

    expect(await screen.findByText("This property can't be booked on this website right now.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: `Back to ${TITLE}` })).toHaveAttribute(
      "href",
      `/?${STAY_QUERY}#availability`
    );
    expect(screen.queryByRole("link", { name: "See our other properties" })).toBeNull();
  });

  it("says there is no request to show on the sent path opened directly", async () => {
    renderSiteAt(`/properties/${SLUG}/sent`, ELITE_PAYLOAD);

    expect(await screen.findByText(/only right after you send it/)).toBeInTheDocument();
    expect(readHeading()).toBe("No request to show");
    expect(readCrumbs()).toBe(`Home / ${TITLE}`);
    expect(screen.queryByText("DBW-7KQ2M")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: `Back to ${TITLE}` })).toHaveAttribute("href", "/#availability");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it.each([`/properties/villa-z/request?${STAY_QUERY}`, `/properties/${SLUG}`, `/properties/${SLUG}/photos`])(
    "shows the not found page on %s",
    async (url) => {
      renderSiteAt(url, ELITE_PAYLOAD);

      expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();
      expect(globalThis.fetch).not.toHaveBeenCalled();
    }
  );

  it("serves the request page under the address the host gave the main property", async () => {
    renderSiteAt(`/properties/villa-main/request?${STAY_QUERY}`, { ...ELITE_PAYLOAD, mainPropertySlug: "villa-main" });

    await screen.findByText("Total");
    expect(readHeading()).toBe("Request to book");
  });

  it("opens the request path in the live view after the check", async () => {
    renderSiteAt(`${LIVE_BASE}/properties/${SLUG}/request?siteId=${SITE_ID}&${STAY_QUERY}`, {
      ...ELITE_PAYLOAD,
      domain: renderPayload.domain,
    });

    await screen.findByText("Total");
    expect(readHeading()).toBe("Request to book");
  });

  it.each([
    ["without", ELITE_PAYLOAD],
    ["with", ELITE_WITH_PAGES_PAYLOAD],
  ])("leads from the quote on the home page of a site %s its own pages to the request page", async (_, payload) => {
    renderSiteAt("/", payload);
    await checkStayOnHomePage();

    const requestLink = await screen.findByRole("link", { name: "Request to book" });
    const { checkIn, checkOut, guests } = quoteBodies()[0];
    expect(requestLink).toHaveAttribute(
      "href",
      `/properties/${SLUG}/request?checkIn=${checkIn}&checkOut=${checkOut}&guests=${guests}`
    );
    expect(screen.queryByLabelText("Your name")).toBeNull();

    fireEvent.click(requestLink);

    expect(await screen.findByLabelText("First name")).toBeInTheDocument();
    expect(readHeading()).toBe("Request to book");
    expect(quoteBodies()).toHaveLength(2);
    expect(quoteBodies()[1]).toEqual(expect.objectContaining({ checkIn, checkOut, guests }));
  });

  it("keeps the short form in the quote panel of a site whose plan is not Elite", async () => {
    renderSiteAt("/", ESSENTIALS_PAYLOAD);
    await checkStayOnHomePage();

    expect(await screen.findByLabelText("Your name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request to book" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Request to book" })).toBeNull();
  });

  it("keeps the home page with its availability section, not the overview of properties", async () => {
    renderSiteAt("/", ELITE_PAYLOAD);

    expect(await screen.findByRole("region", { name: "Availability" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Our properties" })).toBeNull();
  });

  it("shows the home page, not a request page, on the request path of a site whose plan is not Elite", async () => {
    renderSiteAt(REQUEST_URL, ESSENTIALS_PAYLOAD);

    expect(await screen.findByRole("region", { name: "Availability" })).toBeInTheDocument();
    expect(document.querySelector("[data-elite-page]")).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
