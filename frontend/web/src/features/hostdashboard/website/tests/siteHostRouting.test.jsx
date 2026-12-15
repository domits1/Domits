import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import App from "../../../../App";
import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import { applyWebsiteDraftContentOverrides } from "../rendering/websiteDraftContentOverrides";
import { applyWebsiteDraftThemeOverrides } from "../rendering/websiteDraftThemeOverrides";
import { WebsiteTemplateSurface } from "../rendering/WebsiteTemplatePreview";
import { resolveAccommodationImageUrl } from "../../../../utils/accommodationImage";

function mockPage(name) {
  return function MockPage() {
    return name;
  };
}

function mockPassThrough({ children }) {
  return children;
}

jest.mock("@apollo/client", () => ({
  ApolloClient: function ApolloClient() {},
  ApolloProvider: mockPassThrough,
  HttpLink: function HttpLink() {},
  InMemoryCache: function InMemoryCache() {},
}));
jest.mock("react-modal", () => ({ __esModule: true, default: { setAppElement: () => {} } }));
jest.mock("@stripe/stripe-js", () => ({ loadStripe: () => Promise.resolve(null) }));
jest.mock("@stripe/react-stripe-js", () => ({ Elements: mockPassThrough }));
jest.mock("../../../auth/AuthContext", () => ({ AuthProvider: mockPassThrough }));
jest.mock("../../../auth/UserContext", () => ({
  UserProvider: function MockUserProvider({ loadsUser, children }) {
    mockUserLoads.push(loadsUser);
    return children;
  },
}));
jest.mock("../../../auth/guestauth/GuestProtectedRoute", () => mockPassThrough);
jest.mock("../../../auth/hostauth/HostProtectedRoute", () => mockPassThrough);
jest.mock("../../../../utils/userAttributes", () => ({ initializeUserAttributes: jest.fn() }));
jest.mock("../../../../components/base/Footer", () => mockPage("Domits footer"));
jest.mock("../../../../components/base/Header", () => mockPage("Domits header"));
jest.mock("../../../../components/base/navbar", () => mockPage("Domits navbar"));
jest.mock("../../../auth/Login", () => mockPage("Domits login page"));
jest.mock("../../../auth/Register", () => mockPage("Domits register page"));
jest.mock("../../../auth/confirmEmail/ConfirmEmailView.js", () => mockPage("Domits confirm email page"));
jest.mock("../../../bookingengine/listingdetails/pages/listingDetails2", () => mockPage("Domits listing page"));
jest.mock("../../../bookingengine/BookingOverview", () => mockPage("Domits booking overview"));
jest.mock("../../../bookingengine/BookingSend", () => mockPage("Domits booking send"));
jest.mock("../../../bookingengine/ValidatePayment", () => mockPage("Domits validate payment"));
jest.mock("../../../bookingengine/BookingConfirmOverview", () => mockPage("Domits booking confirmation"));
jest.mock("../../../chatwidget/ChatWidget", () => mockPage("Domits chat widget"));
jest.mock("../../../guestaiagent/EmployeeChat", () => mockPage("Domits employee chat"));
jest.mock("../../mainDashboardHost.js", () => mockPage("Domits host dashboard"));
jest.mock("../../../guestdashboard/mainDashboardGuest", () => mockPage("Domits guest dashboard"));
jest.mock("../../../review/views/ReviewPage", () => mockPage("Domits review page"));
jest.mock("../../../stripe/StripeCallback", () => mockPage("Domits stripe callback"));
jest.mock("../../../sustainability/Sustainability", () => mockPage("Domits sustainability page"));
jest.mock("../../../verification/hostverification/HostVerification.js", () => mockPage("Domits verify page"));
jest.mock("../../../verification/hostverification/HostVerifyPhoneNumber.js", () => mockPage("Domits phone page"));
jest.mock("../../../verification/hostverification/HostVerifyPhoneNumberConfirm.js", () =>
  mockPage("Domits phone confirm page")
);
jest.mock("../../AcceptInvite", () => mockPage("Domits accept invite page"));
jest.mock("../WebsitePublicPreviewPage.jsx", () => mockPage("Domits website preview page"));
jest.mock("../../../../pages/about/About", () => mockPage("Domits about page"));
jest.mock("../../../../pages/about/Team", () => mockPage("Domits team page"));
jest.mock("../../../../pages/careers/Careers", () => mockPage("Domits careers page"));
jest.mock("../../../../pages/careers/jobDetails.js", () => mockPage("Domits job page"));
jest.mock("../../../../pages/contact/Contact", () => mockPage("Domits contact page"));
jest.mock("../../../../pages/datasafety/datasafety.js", () => mockPage("Domits data safety page"));
jest.mock("../../../../pages/disclaimers/Disclaimers", () => mockPage("Domits disclaimers page"));
jest.mock("../../../../pages/helpdesk/Helpdesk.js", () => mockPage("Domits helpdesk page"));
jest.mock("../../../../pages/home/Accommodations", () => mockPage("Domits accommodations page"));
jest.mock("../../../../pages/home/homePage.js", () => mockPage("Domits home page"));
jest.mock("../../../../pages/howitworks/Howitworks.js", () => mockPage("Domits how it works page"));
jest.mock("../../../../pages/landingpage/Landing", () => mockPage("Domits landing page"));
jest.mock("../../../../pages/policy/Policy", () => mockPage("Domits policy page"));
jest.mock("../../../../pages/productupdates/ReleaseUpdates.js", () => mockPage("Domits release page"));
jest.mock("../../../../pages/terms/Terms", () => mockPage("Domits terms page"));
jest.mock("../../../../pages/travelinnovationlab/travelinnovation", () => mockPage("Domits innovation page"));
jest.mock("../../../../pages/whydomits/Whydomitstwo.js", () => mockPage("Domits why page"));
jest.mock("../../../../pages/Performance/performance", () => mockPage("Domits performance page"));
jest.mock("../../../../pages/security/security", () => mockPage("Domits security page"));
jest.mock("../../../../pages/channelmanager/Channelmanager.js", () => mockPage("Domits channel manager page"));
jest.mock("../../../../pages/adminproperty/AdminProperty.js", () => mockPage("Domits admin property page"));

jest.mock("../services/websitePublicSiteService", () => ({
  ...jest.requireActual("../services/websitePublicSiteService"),
  fetchPublicWebsiteRenderModel: jest.fn(),
}));
jest.mock("../services/websitePropertyService", () => ({
  enrichWebsitePropertyDetails: async (propertySnapshot) => propertySnapshot,
}));
jest.mock("../services/websitePreviewSync", () => ({
  WEBSITE_LIVE_SITE_UPDATE_MESSAGE_TYPE: "website-live-site-update",
  subscribeToWebsiteLiveSiteUpdates: () => () => {},
}));
jest.mock("../analytics/websiteAnalyticsService", () => ({
  recordPublicWebsiteAnalyticsEventSafely: async () => {},
}));
jest.mock("../analytics/websitePreviewAnalytics", () => ({
  getWebsiteAnalyticsViewport: () => "desktop",
  startWebsitePreviewLcpObserver: () => () => {},
}));
jest.mock("../rendering/booking/QuoteAvailabilitySection", () => ({
  __esModule: true,
  default: function QuoteAvailabilitySectionStub({ siteId }) {
    return <div data-testid="quote-availability" data-site-id={siteId} />;
  },
}));

jest.mock("../rendering/templates/PanoramaLandingTemplate", () => {
  const { createElement } = jest.requireActual("react");
  const { default: PanoramaLandingTemplate } = jest.requireActual("../rendering/templates/PanoramaLandingTemplate");
  return {
    __esModule: true,
    default: function RecordedPanoramaLandingTemplate(props) {
      mockTemplateProps.push(props);
      return createElement(PanoramaLandingTemplate, props);
    },
  };
});

const mockTemplateProps = [];
const mockUserLoads = [];
const { initializeUserAttributes } = jest.requireMock("../../../../utils/userAttributes");
const { fetchPublicWebsiteRenderModel, PublicWebsiteRequestError } = jest.requireMock(
  "../services/websitePublicSiteService"
);

const SITE_DOMAIN = renderPayload.domain.domain;
const SITE_ID = renderPayload.site.id;
const SITE_TITLE = "Wellness Villa Bisous | Ubud, Indonesia";
const NOT_FOUND_TEXT = "The page you were looking for does not exist or has been removed";
const INDEX_TITLE = "Domits - Holiday rentals, campers, boats and more...";
const SITE_HOST_PAYLOAD = { ...renderPayload, domain: { ...renderPayload.domain, domain: "localhost" } };
const GALLERY_AND_CONTACT_ON = { gallery: { enabled: true }, contact: { enabled: true, navLabel: "Reach us" } };

const withSitePages = (payload, sitePages) => ({
  ...payload,
  contentOverrides: { ...payload.contentOverrides, sitePages },
});

const lastTemplateProps = () => mockTemplateProps.at(-1);

const listSectionIds = () => {
  const elitePage = document.querySelector(".publicPreviewCanvas [data-elite-page]");
  if (elitePage) {
    return [elitePage.dataset.elitePage];
  }
  return Array.from(document.querySelectorAll(".publicPreviewCanvas article > section[id]")).map((section) => section.id);
};

const getTopMenu = () => document.querySelector(".templateTopBarNav");

const placeAvailabilityAt = (top) =>
  jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function placeElement() {
    return { top: this.id === "availability" ? top : 0, height: 0 };
  });

const listSmoothScrolls = () => globalThis.scrollTo.mock.calls.filter(([options]) => typeof options === "object");

const buildModel = (payload) =>
  applyWebsiteDraftContentOverrides(
    applyWebsiteDraftThemeOverrides(
      buildWebsiteTemplateModel({ propertyDetails: payload.propertySnapshot, summaryProperty: null }),
      payload.themeOverrides
    ),
    payload.contentOverrides,
    payload.site.templateKey
  );

const renderTodaysSiteHtml = async () => {
  const model = buildModel(renderPayload);
  const { container, unmount } = render(
    <MemoryRouter>
      <WebsiteTemplateSurface
        templateId={renderPayload.site.templateKey}
        model={model}
        showContactWidget={model.visibility?.chatWidget ?? true}
        showBrowserChrome={false}
        enableScrollReveal
        quoteContext={{ siteId: SITE_ID }}
      />
    </MemoryRouter>
  );
  await screen.findByTestId("quote-availability");
  const html = container.innerHTML;
  unmount();
  return html;
};

const renderAppAt = (url) => {
  globalThis.history.replaceState(null, "", url);
  return render(<App />);
};

const moveTo = (url) =>
  act(async () => {
    globalThis.history.pushState(null, "", url);
    globalThis.dispatchEvent(new PopStateEvent("popstate"));
  });

const readSiteHtml = async () => {
  await screen.findByTestId("quote-availability");
  return document.querySelector(".publicPreviewCanvas").innerHTML;
};

beforeEach(() => {
  mockTemplateProps.length = 0;
  fetchPublicWebsiteRenderModel.mockResolvedValue(renderPayload);
  jest.spyOn(globalThis, "scrollTo").mockImplementation(() => {});
  document.title = "Domits";
});

afterEach(() => {
  jest.restoreAllMocks();
  delete process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE;
  delete globalThis.fetch;
  globalThis.history.replaceState(null, "", "/");
});

describe("the Domits user on a public site", () => {
  beforeEach(() => {
    mockUserLoads.length = 0;
    initializeUserAttributes.mockClear();
  });

  it.each([
    ["a site host", "/", "true"],
    ["the live view", `/website-live/${SITE_DOMAIN}`, ""],
    ["the live view written in mixed case", `/Website-Live/${SITE_DOMAIN}`, ""],
  ])("is not loaded on %s", async (_name, url, surface) => {
    process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = surface;
    renderAppAt(url);
    await screen.findByTestId("quote-availability", {}, { timeout: 10000 });

    expect(initializeUserAttributes).not.toHaveBeenCalled();
    expect([...new Set(mockUserLoads)]).toEqual([false]);
    expect(document.body.textContent).not.toContain("Domits header");
  }, 15000);

  it.each([["Domits", ""], ["a site host", "true"]])("is loaded on the host dashboard of %s", (_name, surface) => {
    process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = surface;
    renderAppAt("/hostdashboard");

    expect(initializeUserAttributes).toHaveBeenCalledTimes(1);
    expect([...new Set(mockUserLoads)]).toEqual([true]);
  });

  it("is loaded when the live view moves on to the host dashboard", async () => {
    renderAppAt(`/website-live/${SITE_DOMAIN}`);
    await screen.findByTestId("quote-availability", {}, { timeout: 10000 });
    await moveTo("/hostdashboard");

    expect(initializeUserAttributes).toHaveBeenCalledTimes(1);
    expect(mockUserLoads.at(-1)).toBe(true);
  }, 15000);
});

describe("site host routing for a site without site pages", () => {
  beforeEach(() => {
    process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = "true";
    fetchPublicWebsiteRenderModel.mockResolvedValue(SITE_HOST_PAYLOAD);
  });

  it.each([
    "/",
    "/gallery",
    "/accommodation",
    "/contact-us",
    "/Gallery",
    "/gallery/",
    "/unknown",
    "/gallery/photos",
    "/gallery?sitePages=%7B%22gallery%22%3A%7B%22enabled%22%3Atrue%7D%7D",
  ])("renders the site as today on %s", async (url) => {
    const todaysHtml = await renderTodaysSiteHtml();

    renderAppAt(url);

    expect(await readSiteHtml()).toBe(todaysHtml);
    expect(lastTemplateProps().activePageKey).toBe("main");
    expect(document.title).toBe(SITE_TITLE);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledWith({ siteId: "", domain: "localhost" });
  });

  it.each([
    ["/contact", "Domits contact page"],
    ["/about", "Domits about page"],
    ["/policy", "Domits policy page"],
    ["/terms", "Domits terms page"],
  ])("keeps the Domits page on %s", (url, pageText) => {
    renderAppAt(url);

    expect(screen.getByText(pageText)).toBeInTheDocument();
    expect(fetchPublicWebsiteRenderModel).not.toHaveBeenCalled();
  });

  it.each(["gallery", "unknown", "gallery/photos"])(
    "renders the host's own site as today under the live view path %s",
    async (sitePath) => {
      const todaysHtml = await renderTodaysSiteHtml();

      renderAppAt(`/website-live/${SITE_DOMAIN}/${sitePath}`);

      expect(await readSiteHtml()).toBe(todaysHtml);
      expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledWith({ siteId: "", domain: "localhost" });
    }
  );

  it("loads the site of the live view domain as today on the live view root", async () => {
    renderAppAt(`/website-live/${SITE_DOMAIN}`);
    await screen.findByTestId("quote-availability");

    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledWith({ siteId: "", domain: SITE_DOMAIN });
  });

  it.each(["/website-live/localhost", "/website-live?siteId="])(
    "keeps the loaded site when the guest moves to %s and back",
    async (url) => {
      renderAppAt("/");
      await screen.findByTestId("quote-availability");

      await act(async () => {
        globalThis.history.pushState(null, "", url);
        globalThis.dispatchEvent(new PopStateEvent("popstate"));
      });
      await act(async () => {
        globalThis.history.back();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(screen.getByTestId("quote-availability")).toBeInTheDocument();
      expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
    }
  );

  it("does not scroll when the site is opened at the availability anchor", async () => {
    placeAvailabilityAt(900);

    renderAppAt("/#availability");
    await readSiteHtml();

    expect(listSmoothScrolls()).toEqual([]);
  });
});

describe("site host routing for a site with site pages", () => {
  beforeEach(() => {
    process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = "true";
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSitePages(SITE_HOST_PAYLOAD, GALLERY_AND_CONTACT_ON));
  });

  it.each([
    ["/gallery", "gallery", ["gallery"]],
    ["/contact-us", "contact", ["contact"]],
    ["/accommodation", "main", ["overview", "about", "features", "lifestyle", "availability"]],
    ["/unknown", "main", ["overview", "about", "features", "lifestyle", "availability"]],
  ])("routes %s to the %s page", async (url, pageKey, sectionIds) => {
    renderAppAt(url);

    await screen.findByRole("link", { name: "Home" });

    expect(lastTemplateProps().activePageKey).toBe(pageKey);
    expect(listSectionIds()).toEqual(sectionIds);
  });

  it("moves between pages through the menu without loading the site again", async () => {
    renderAppAt("/");
    await screen.findByTestId("quote-availability");

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Gallery" }));

    expect(globalThis.location.pathname).toBe("/gallery");
    expect(listSectionIds()).toEqual(["gallery"]);

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Reach us" }));
    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Home" }));

    expect(globalThis.location.pathname).toBe("/");
    expect(await screen.findByTestId("quote-availability")).toBeInTheDocument();
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
  });

  it("scrolls to availability after the top scroll when Book leaves a page", async () => {
    placeAvailabilityAt(900);
    renderAppAt("/gallery");
    await screen.findByRole("link", { name: "Home" });
    globalThis.scrollTo.mockClear();

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Book" }));

    expect(`${globalThis.location.pathname}${globalThis.location.hash}`).toBe("/#availability");
    expect(globalThis.scrollTo.mock.calls).toEqual([[0, 0], [{ top: 882, behavior: "smooth" }]]);
  });

  it("stays at the top when Home leaves a page", async () => {
    placeAvailabilityAt(900);
    renderAppAt("/gallery");
    await screen.findByRole("link", { name: "Home" });
    globalThis.scrollTo.mockClear();

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Home" }));

    expect(globalThis.scrollTo.mock.calls).toEqual([[0, 0]]);
  });

  it("reveals the sections of the page the guest moves to", async () => {
    renderAppAt("/");
    await screen.findByTestId("quote-availability");

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Gallery" }));
    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Home" }));

    const revealTargets = Array.from(document.querySelectorAll(".publicPreviewCanvas [data-scroll-reveal]"));
    expect(revealTargets.length).toBeGreaterThan(0);
    expect(revealTargets.filter((target) => !target.classList.contains("scrollRevealVisible"))).toEqual([]);
  });

  it("shows the site as today on a page path once the pages are no longer served", async () => {
    const todaysHtml = await renderTodaysSiteHtml();
    renderAppAt("/gallery");
    await screen.findByRole("link", { name: "Home" });
    expect(listSectionIds()).toEqual(["gallery"]);

    fetchPublicWebsiteRenderModel.mockResolvedValue(SITE_HOST_PAYLOAD);
    await act(async () => {
      globalThis.dispatchEvent(
        new MessageEvent("message", { data: { type: "website-live-site-update", domain: "localhost" } })
      );
    });

    expect(await readSiteHtml()).toBe(todaysHtml);
    expect(lastTemplateProps().activePageKey).toBe("main");
    expect(globalThis.location.pathname).toBe("/gallery");
  });
});

describe("marketplace routing for site paths", () => {
  it.each(["/gallery", "/accommodation", "/contact-us"])("shows the not found page on %s", (url) => {
    renderAppAt(url);

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(fetchPublicWebsiteRenderModel).not.toHaveBeenCalled();
  });

  it("shows the site in the live view", async () => {
    const todaysHtml = await renderTodaysSiteHtml();

    renderAppAt(`/website-live/${SITE_DOMAIN}?siteId=${SITE_ID}`);

    expect(await readSiteHtml()).toBe(todaysHtml);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledWith({ siteId: SITE_ID, domain: SITE_DOMAIN });
  });

  it("writes the calendar text in the language of the site", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue({
      ...renderPayload,
      site: { ...renderPayload.site, primaryLocale: "nl" },
    });

    renderAppAt(`/website-live/${SITE_DOMAIN}?siteId=${SITE_ID}`);
    await readSiteHtml();

    expect(lastTemplateProps().model.calendarSection.description).toBe(
      "Kies je data om de beschikbaarheid en de prijs van je verblijf te zien."
    );
  });

  it.each(["unknown", "gallery/photos", "contact", "main", "%2F", "%2Fgallery"])(
    "shows the not found page under the live view on %s",
    (sitePath) => {
      renderAppAt(`/website-live/${SITE_DOMAIN}/${sitePath}?siteId=${SITE_ID}`);

      expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
      expect(fetchPublicWebsiteRenderModel).not.toHaveBeenCalled();
    }
  );
});

describe("marketplace live view page paths of a site without that page on", () => {
  const ALL_ON = { gallery: { enabled: true }, accommodation: { enabled: true }, contact: { enabled: true } };
  const arrangeSiteWithout = () => fetchPublicWebsiteRenderModel.mockResolvedValue(renderPayload);
  const arrangePageOff = (pageKey) =>
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSitePages(renderPayload, { ...ALL_ON, [pageKey]: { enabled: false } })
    );
  const arrangeUnknownDomain = () =>
    fetchPublicWebsiteRenderModel.mockRejectedValue(new PublicWebsiteRequestError("Published website not found.", 404));
  const arrangeLoadFailure = () => fetchPublicWebsiteRenderModel.mockRejectedValue(new TypeError("Failed to fetch"));
  const CASES = [
    ["a site without pages", arrangeSiteWithout],
    ["a site with that page off", arrangePageOff],
    ["an unknown domain", arrangeUnknownDomain],
    ["a site that fails to load", arrangeLoadFailure],
  ];
  const PAGE_PATHS = [
    ["gallery", "gallery"],
    ["accommodation", "accommodation"],
    ["contact-us", "contact"],
    ["Gallery/", "gallery"],
  ];

  beforeEach(() => {
    document.title = INDEX_TITLE;
  });

  it.each(
    CASES.flatMap(([name, arrange]) => PAGE_PATHS.map(([sitePath, pageKey]) => [sitePath, name, arrange, pageKey]))
  )("shows the not found page as today on %s for %s", async (sitePath, _, arrange, pageKey) => {
    arrange(pageKey);

    const metaTagsBefore = document.head.querySelectorAll("meta").length;
    renderAppAt(`/website-live/${SITE_DOMAIN}/${sitePath}?siteId=${SITE_ID}`);
    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(document.querySelector(".publicPreviewCanvas")).toBeNull();
    expect(document.title).toBe("Domits");
    expect(document.head.querySelectorAll("meta").length).toBe(metaTagsBefore);
    expect(fetchPublicWebsiteRenderModel.mock.calls.length).toBeLessThanOrEqual(1);
  });
});

describe("marketplace live view page checks", () => {
  it("reads each site once while the live view stays open", async () => {
    let resolveFirstCheck = () => {};
    fetchPublicWebsiteRenderModel.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirstCheck = resolve;
      })
    );
    renderAppAt(`/website-live/${SITE_DOMAIN}/gallery`);

    await moveTo(`/website-live/${SITE_DOMAIN}/unknown`);
    await moveTo("/website-live/other.example/gallery");
    await moveTo(`/website-live/${SITE_DOMAIN}/contact-us`);
    await act(async () => resolveFirstCheck(renderPayload));
    await moveTo("/website-live/other.example/gallery");

    expect(fetchPublicWebsiteRenderModel.mock.calls.map(([request]) => request.domain)).toEqual([
      SITE_DOMAIN,
      "other.example",
    ]);
  });
});

describe("live view routing for a site with site pages", () => {
  const LIVE_BASE = `/website-live/${SITE_DOMAIN}`;
  const SITE_SEARCH = `?siteId=${SITE_ID}`;

  const readMenuHrefs = () => Array.from(getTopMenu().children).map((item) => item.getAttribute("href"));

  beforeEach(() => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSitePages(renderPayload, GALLERY_AND_CONTACT_ON));
  });

  it("links every page under the live view and keeps the site id", async () => {
    renderAppAt(`${LIVE_BASE}/gallery${SITE_SEARCH}`);
    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    await screen.findByRole("link", { name: "Home" });

    expect(listSectionIds()).toEqual(["gallery"]);
    expect(document.title).toBe("Gallery | Wellness Villa Bisous");
    expect(readMenuHrefs()).toEqual([
      `${LIVE_BASE}${SITE_SEARCH}`,
      `${LIVE_BASE}/gallery${SITE_SEARCH}`,
      `${LIVE_BASE}/contact-us${SITE_SEARCH}`,
      `${LIVE_BASE}${SITE_SEARCH}#availability`,
    ]);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(2);
  });

  it("shows the not found page, not the previous site, while another site's page loads", async () => {
    renderAppAt("/website-live/b.example/gallery");
    await screen.findByRole("link", { name: "Home" });
    await moveTo(`${LIVE_BASE}/gallery`);
    await screen.findByRole("link", { name: "Home" });
    fetchPublicWebsiteRenderModel.mockReturnValue(new Promise(() => {}));
    mockTemplateProps.length = 0;

    await moveTo("/website-live/b.example/gallery");

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(mockTemplateProps.length).toBe(0);
  });

  it("keeps a newer load of the site over an older check", async () => {
    let resolveCheck = () => {};
    fetchPublicWebsiteRenderModel.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCheck = resolve;
      })
    );
    renderAppAt(`${LIVE_BASE}/gallery${SITE_SEARCH}`);
    fetchPublicWebsiteRenderModel.mockResolvedValueOnce(renderPayload);
    await moveTo(`${LIVE_BASE}${SITE_SEARCH}`);
    await screen.findByTestId("quote-availability");
    await act(async () => resolveCheck(withSitePages(renderPayload, GALLERY_AND_CONTACT_ON)));
    await moveTo(`${LIVE_BASE}/unknown${SITE_SEARCH}`);
    await moveTo(`${LIVE_BASE}/gallery${SITE_SEARCH}`);

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(2);
  });

  it("shows the not found page once a refresh no longer serves the page", async () => {
    renderAppAt(`${LIVE_BASE}/gallery${SITE_SEARCH}`);
    await screen.findByRole("link", { name: "Home" });

    fetchPublicWebsiteRenderModel.mockResolvedValue(renderPayload);
    mockTemplateProps.length = 0;
    await act(async () => {
      globalThis.dispatchEvent(
        new MessageEvent("message", { data: { type: "website-live-site-update", siteId: SITE_ID } })
      );
    });

    expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(mockTemplateProps.filter((props) => props.activePageKey === "main").length).toBe(0);
  });

  it("keeps the failed load of one site from hiding the pages of the next", async () => {
    fetchPublicWebsiteRenderModel.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    renderAppAt(`${LIVE_BASE}${SITE_SEARCH}`);
    await screen.findByText("Failed to fetch");
    fetchPublicWebsiteRenderModel.mockReturnValueOnce(new Promise(() => {}));

    await moveTo("/website-live/other.example");
    await moveTo("/website-live/other.example/gallery");

    expect(await screen.findByRole("link", { name: "Home" })).toBeInTheDocument();
  });

  it("shows the not found page once a refresh of the page fails", async () => {
    renderAppAt(`${LIVE_BASE}/gallery${SITE_SEARCH}`);
    await screen.findByRole("link", { name: "Home" });

    fetchPublicWebsiteRenderModel.mockRejectedValue(new TypeError("Failed to fetch"));
    await act(async () => {
      globalThis.dispatchEvent(
        new MessageEvent("message", { data: { type: "website-live-site-update", siteId: SITE_ID } })
      );
    });

    expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(document.head.querySelector('meta[name="robots"]')).toBeNull();
  });

  it("encodes the domain of the live view in the page links", async () => {
    renderAppAt(`/website-live/${encodeURIComponent("Villa Bisous.example")}/gallery${SITE_SEARCH}`);
    await screen.findByRole("link", { name: "Home" });

    expect(readMenuHrefs()[1]).toBe(`/website-live/villa%20bisous.example/gallery${SITE_SEARCH}`);
  });

  it("moves between pages under the live view without loading the site again", async () => {
    renderAppAt(`${LIVE_BASE}${SITE_SEARCH}`);
    await screen.findByTestId("quote-availability");
    await act(async () => {});

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Reach us" }));

    expect(`${globalThis.location.pathname}${globalThis.location.search}`).toBe(
      `${LIVE_BASE}/contact-us${SITE_SEARCH}`
    );
    expect(listSectionIds()).toEqual(["contact"]);

    fireEvent.click(within(getTopMenu()).getByRole("link", { name: "Home" }));

    expect(await screen.findByTestId("quote-availability")).toBeInTheDocument();
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledWith({ siteId: SITE_ID, domain: SITE_DOMAIN });
  });
});

describe("property paths of a site without a served list of properties", () => {
  const PROPERTY_PATHS = [
    "properties/villa-b",
    "properties/villa-b/photos",
    "properties/villa-b/request",
    "Properties/Villa-B/",
  ];
  const withStaleSiteProperties = (payload) => ({
    ...payload,
    contentOverrides: {
      ...payload.contentOverrides,
      siteProperties: [
        { propertyId: renderPayload.site.propertyId, slug: "villa-a" },
        { propertyId: "property-b", slug: "villa-b" },
      ],
    },
  });
  const SITES = [
    ["without a list", (payload) => payload],
    ["with a stale list in its overrides", withStaleSiteProperties],
  ];

  describe("on the site's own domain", () => {
    beforeEach(() => {
      process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = "true";
    });

    it.each(
      SITES.flatMap(([name, arrange]) => [...PROPERTY_PATHS, "properties"].map((sitePath) => [sitePath, name, arrange]))
    )("renders the home page as today on /%s for a site %s", async (sitePath, _, arrange) => {
      fetchPublicWebsiteRenderModel.mockResolvedValue(arrange(SITE_HOST_PAYLOAD));
      const todaysHtml = await renderTodaysSiteHtml();

      renderAppAt(`/${sitePath}`);

      expect(await readSiteHtml()).toBe(todaysHtml);
      expect(lastTemplateProps().activePageKey).toBe("main");
      expect(document.title).toBe(SITE_TITLE);
      expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
    });
  });

  describe("in the live view", () => {
    beforeEach(() => {
      document.title = INDEX_TITLE;
    });

    it.each(SITES.flatMap(([name, arrange]) => PROPERTY_PATHS.map((sitePath) => [sitePath, name, arrange])))(
      "shows the not found page as today on %s for a site %s",
      async (sitePath, _, arrange) => {
        fetchPublicWebsiteRenderModel.mockResolvedValue(arrange(renderPayload));
        const metaTagsBefore = document.head.querySelectorAll("meta").length;

        renderAppAt(`/website-live/${SITE_DOMAIN}/${sitePath}?siteId=${SITE_ID}`);
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });

        expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
        expect(document.querySelector(".publicPreviewCanvas")).toBeNull();
        expect(document.title).toBe("Domits");
        expect(document.head.querySelectorAll("meta").length).toBe(metaTagsBefore);
        expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
      }
    );

    it.each(["properties/villa_b", "properties/villa-b/reviews", "properties/villa-b/photos/2"])(
      "shows the not found page without a request on %s",
      (sitePath) => {
        renderAppAt(`/website-live/${SITE_DOMAIN}/${sitePath}?siteId=${SITE_ID}`);

        expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
        expect(fetchPublicWebsiteRenderModel).not.toHaveBeenCalled();
      }
    );
  });
});

const VILLA_B_SNAPSHOT = {
  property: { id: "property-b", title: "Villa B", description: "A quiet garden villa with a pond." },
  location: { city: "Ubud", country: "Indonesia" },
  generalDetails: [{ detail: "Guests", value: 4 }],
  amenities: [{ amenityId: "12" }],
  images: [{ image_id: "image-b", sort_order: 0, status: "READY", web_key: "images/property-b/image-b/web.jpg" }],
};
const SITE_PROPERTIES = [
  { propertyId: renderPayload.site.propertyId, slug: "villa-a", isMainProperty: true },
  { propertyId: "property-b", slug: "villa-b", isMainProperty: false, propertySnapshot: VILLA_B_SNAPSHOT },
];
const VILLA_C = {
  propertyId: "property-c",
  slug: "villa-c",
  isMainProperty: false,
  propertySnapshot: { property: { id: "property-c", title: "Villa C" } },
};
const withSiteProperties = (payload, siteProperties = SITE_PROPERTIES) => ({ ...payload, siteProperties });
const readPageHeading = () => document.querySelector("[data-panorama-page-header] h1")?.textContent;
const readMenuItems = () =>
  Array.from(getTopMenu().children).map((item) => [item.textContent, item.getAttribute("href")]);
const sendSiteUpdate = (target) =>
  act(async () => {
    globalThis.dispatchEvent(new MessageEvent("message", { data: { type: "website-live-site-update", ...target } }));
  });
const STAY_QUERY = "checkIn=2099-01-10&checkOut=2099-01-14&guests=3";
const quoteResponse = (propertyId) => ({
  ok: true,
  status: 200,
  text: async () =>
    JSON.stringify({
      quoteId: "quote-1",
      propertyId,
      checkIn: "2099-01-10",
      checkOut: "2099-01-14",
      nights: 4,
      guestCount: 3,
      priceBreakdown: { currency: "EUR", nightlyBaseTotal: 80000, cleaningFee: 0, total: 80000 },
      expiresAt: "2099-01-01T10:00:00.000Z",
      quoteToken: "token-1",
    }),
});
const waitForPropertyPage = () => screen.findByText("Our properties", { selector: "[data-panorama-page-header] a" });

describe("property paths of an Elite website on its own domain", () => {
  beforeEach(() => {
    process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = "true";
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSiteProperties(SITE_HOST_PAYLOAD));
  });

  it.each(["/properties/villa-b", "/Properties/Villa-B/", "/properties/villa%2Db"])(
    "shows the page of the other property on %s",
    async (url) => {
      renderAppAt(url);
      await waitForPropertyPage();

      expect(lastTemplateProps().sitePropertyPage.kind).toBe("property");
      expect(lastTemplateProps().model.source.propertyId).toBe("property-b");
      expect(readPageHeading()).toBe("Villa B");
      expect(document.querySelector("[data-panorama-page-header] p").textContent).toBe(
        "Our properties / Ubud, Indonesia"
      );
      expect(listSectionIds()).toEqual(["property"]);
      expect(await screen.findByLabelText("Check in")).toHaveValue("");
      expect(screen.getAllByRole("complementary", { name: "Price and availability" })).toHaveLength(1);
      expect(readMenuItems()).toEqual([["Our properties", "/"]]);
      expect(screen.getByRole("link", { name: "Wellness Villa Bisous" })).toHaveAttribute("href", "/");
      expect(document.title).toBe("Villa B | Wellness Villa Bisous");
    }
  );

  it("shows the photos page of the other property on its photos path, and links it from the property page", async () => {
    renderAppAt(`/properties/villa-b?${STAY_QUERY}`);
    await waitForPropertyPage();
    expect(screen.getByRole("link", { name: "View all photos" })).toHaveAttribute(
      "href",
      `/properties/villa-b/photos?${STAY_QUERY}`
    );

    await moveTo(`/properties/villa-b/photos?${STAY_QUERY}`);

    expect(lastTemplateProps().sitePropertyPage.kind).toBe("photos");
    expect(lastTemplateProps().model.source.propertyId).toBe("property-b");
    expect(readPageHeading()).toBe("Photos of Villa B");
    expect(listSectionIds()).toEqual(["property-photos"]);
    expect(document.querySelector("[data-panorama-page-header]").dataset.eliteHeader).toBe("light");
    expect(screen.getByRole("link", { name: "Villa B" })).toHaveAttribute("href", `/properties/villa-b?${STAY_QUERY}`);
    expect(screen.getByRole("link", { name: "Back to Villa B" })).toHaveAttribute(
      "href",
      `/properties/villa-b?${STAY_QUERY}`
    );
    expect(readMenuItems()).toEqual([["Our properties", "/"]]);
    expect(document.querySelectorAll("[data-gallery-layout] img")).toHaveLength(1);
    expect(document.title).toBe("Villa B | Wellness Villa Bisous");
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
  });

  it("has no photos link on the page of a property without photos", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties(SITE_HOST_PAYLOAD, [...SITE_PROPERTIES, VILLA_C])
    );
    renderAppAt("/properties/villa-c");
    await waitForPropertyPage();

    expect(readPageHeading()).toBe("Villa C");
    expect(screen.queryByRole("link", { name: "View all photos" })).toBeNull();
  });

  it("shows every photo of the property past the sixth and opens the last one in the photo browser", async () => {
    const images = Array.from({ length: 8 }, (_, index) => ({
      image_id: `image-b${index}`,
      sort_order: index,
      status: "READY",
      web_key: `images/property-b/image-b${index}/web.jpg`,
    }));
    const villaB = { ...SITE_PROPERTIES[1], propertySnapshot: { ...VILLA_B_SNAPSHOT, images } };
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties(SITE_HOST_PAYLOAD, [SITE_PROPERTIES[0], villaB])
    );
    renderAppAt("/properties/villa-b/photos");
    await waitForPropertyPage();

    const photos = document.querySelectorAll("[data-gallery-layout] img");
    expect(photos).toHaveLength(8);
    expect(photos[7].getAttribute("src")).toContain("image-b7");
    fireEvent.click(document.querySelectorAll("[data-gallery-layout] [role='button']")[7]);

    await waitFor(() =>
      expect(document.querySelector(".overlay-main-image")?.getAttribute("src")).toContain("image-b7")
    );
  });

  it("shows each photo once when the main property's gallery holds a later photo in its first slot", async () => {
    const images = Array.from({ length: 8 }, (_, index) => ({
      image_id: `image-a${index}`,
      sort_order: index,
      status: "READY",
      web_key: `images/property-a/image-a${index}/web.jpg`,
    }));
    const contentOverrides = {
      ...SITE_HOST_PAYLOAD.contentOverrides,
      galleryImages: [resolveAccommodationImageUrl(images[7], "web")],
    };
    const propertySnapshot = { ...SITE_HOST_PAYLOAD.propertySnapshot, images };
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties({ ...SITE_HOST_PAYLOAD, propertySnapshot, contentOverrides })
    );
    renderAppAt("/properties/villa-a/photos");
    await waitForPropertyPage();

    const photos = [...document.querySelectorAll("[data-gallery-layout] img")];
    expect(photos.map((photo) => /image-a(\d)/.exec(photo.src)[1])).toEqual(["7", "1", "2", "3", "4", "5", "0", "6"]);
  });

  it("shows the request page of the other property on its request path", async () => {
    renderAppAt(`/properties/villa-b/request?${STAY_QUERY}`);
    await waitForPropertyPage();

    expect(lastTemplateProps().sitePropertyPage.kind).toBe("request");
    expect(lastTemplateProps().model.source.propertyId).toBe("property-b");
    expect(readPageHeading()).toBe("Request to book");
    expect(listSectionIds()).toEqual(["request"]);
    expect(readMenuItems()).toEqual([["Our properties", "/"]]);
    expect(screen.getByRole("link", { name: "Villa B" })).toHaveAttribute("href", `/properties/villa-b?${STAY_QUERY}`);
    expect(document.title).toBe("Villa B | Wellness Villa Bisous");
  });

  it("shows the page of the main property from the site's own model", async () => {
    renderAppAt("/properties/villa-a");
    await waitForPropertyPage();

    expect(lastTemplateProps().model.source.propertyId).toBe(renderPayload.site.propertyId);
    expect(readMenuItems()).toEqual([["Our properties", "/"]]);
    expect(document.title).toBe(SITE_TITLE);
  });

  it("links the overview and the site's own contact page in the menu of a property page", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties(withSitePages(SITE_HOST_PAYLOAD, GALLERY_AND_CONTACT_ON))
    );
    renderAppAt("/properties/villa-b");
    await waitForPropertyPage();

    expect(readMenuItems()).toEqual([
      ["Our properties", "/"],
      ["Reach us", "/contact-us"],
    ]);
  });

  it.each([
    "/properties/villa-c",
    "/properties/villa-b/reviews",
    "/properties/__proto__",
    "/properties//photos",
    "/properties/villa%2Fb",
  ])("shows the not found page on %s", async (url) => {
    renderAppAt(url);

    expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(document.querySelector(".publicPreviewCanvas")).toBeNull();
    expect(document.title).toBe("Domits");
    expect(document.head.querySelector('meta[property="og:title"]')).toBeNull();
  });

  it.each(["/", "/properties", "/gallery", "/website-live/localhost/properties/villa-b"])(
    "shows the overview of all properties on %s",
    async (url) => {
      renderAppAt(url);

      expect(await screen.findByRole("heading", { name: "Our properties" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /^Villa B/ })).toHaveAttribute("href", "/properties/villa-b");
      expect(mockTemplateProps.length).toBe(0);
    }
  );

  it("routes as a site without the list once fewer than two properties are usable", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties(SITE_HOST_PAYLOAD, [SITE_PROPERTIES[0], { ...SITE_PROPERTIES[1], propertySnapshot: null }])
    );
    const todaysHtml = await renderTodaysSiteHtml();

    renderAppAt("/properties/villa-b");

    expect(await readSiteHtml()).toBe(todaysHtml);
  });

  it("shows the home page as today once fewer than two properties are usable", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSiteProperties(SITE_HOST_PAYLOAD, [SITE_PROPERTIES[0]]));
    const todaysHtml = await renderTodaysSiteHtml();

    renderAppAt("/");

    expect(await readSiteHtml()).toBe(todaysHtml);
  });

  it("shows the not found page once a refresh no longer serves the property, also while it reloads", async () => {
    renderAppAt("/properties/villa-b");
    await waitForPropertyPage();

    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties(SITE_HOST_PAYLOAD, [SITE_PROPERTIES[0], VILLA_C])
    );
    await sendSiteUpdate({ domain: "localhost" });
    expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();

    fetchPublicWebsiteRenderModel.mockReturnValue(new Promise(() => {}));
    await sendSiteUpdate({ domain: "localhost" });

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
  });

  it("shows the home page as today once a refresh no longer serves the list", async () => {
    const todaysHtml = await renderTodaysSiteHtml();
    renderAppAt("/properties/villa-b");
    await waitForPropertyPage();

    fetchPublicWebsiteRenderModel.mockResolvedValue(SITE_HOST_PAYLOAD);
    await sendSiteUpdate({ domain: "localhost" });

    expect(await readSiteHtml()).toBe(todaysHtml);
  });
});

describe("property paths of an Elite website in the live view", () => {
  const LIVE_BASE = `/website-live/${SITE_DOMAIN}`;
  const SITE_SEARCH = `?siteId=${SITE_ID}`;

  beforeEach(() => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSiteProperties(renderPayload));
  });

  it("opens the property page after the check and links under the live view", async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(quoteResponse("property-b"));
    renderAppAt(`${LIVE_BASE}/properties/villa-b${SITE_SEARCH}&${STAY_QUERY}`);
    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    await waitForPropertyPage();

    expect(readPageHeading()).toBe("Villa B");
    expect(readMenuItems()).toEqual([["Our properties", `${LIVE_BASE}${SITE_SEARCH}`]]);
    expect(await waitForPropertyPage()).toHaveAttribute("href", `${LIVE_BASE}${SITE_SEARCH}`);
    expect(await screen.findByRole("link", { name: "Request to book" })).toHaveAttribute(
      "href",
      `${LIVE_BASE}/properties/villa-b/request${SITE_SEARCH}&${STAY_QUERY}`
    );
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(2);
  });

  it("opens the photos path after the check and links under the live view", async () => {
    renderAppAt(`${LIVE_BASE}/properties/villa-b/photos${SITE_SEARCH}`);
    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    await waitForPropertyPage();

    expect(readPageHeading()).toBe("Photos of Villa B");
    expect(readMenuItems()).toEqual([["Our properties", `${LIVE_BASE}${SITE_SEARCH}`]]);
    expect(screen.getByRole("link", { name: "Back to Villa B" })).toHaveAttribute(
      "href",
      `${LIVE_BASE}/properties/villa-b${SITE_SEARCH}`
    );
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(2);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenLastCalledWith({ siteId: SITE_ID, domain: SITE_DOMAIN });
  });

  it("opens the request path after the check and links under the live view", async () => {
    renderAppAt(`${LIVE_BASE}/properties/villa-b/request${SITE_SEARCH}`);
    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    await waitForPropertyPage();

    expect(readPageHeading()).toBe("Request to book");
    expect(readMenuItems()).toEqual([["Our properties", `${LIVE_BASE}${SITE_SEARCH}`]]);
    expect(screen.getByRole("link", { name: "Villa B" })).toHaveAttribute(
      "href",
      `${LIVE_BASE}/properties/villa-b${SITE_SEARCH}`
    );
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      "an unknown slug",
      "villa-c",
      () => fetchPublicWebsiteRenderModel.mockResolvedValue(withSiteProperties(renderPayload)),
    ],
    [
      "a property without a snapshot",
      "villa-b",
      () =>
        fetchPublicWebsiteRenderModel.mockResolvedValue(
          withSiteProperties(renderPayload, [SITE_PROPERTIES[0], { ...SITE_PROPERTIES[1], propertySnapshot: null }])
        ),
    ],
    ["a check that fails", "villa-b", () => fetchPublicWebsiteRenderModel.mockRejectedValue(new TypeError("Failed"))],
  ])("keeps the not found page after the check for %s", async (_, slug, arrange) => {
    arrange();
    renderAppAt(`${LIVE_BASE}/properties/${slug}${SITE_SEARCH}`);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(mockTemplateProps.length).toBe(0);
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
  });

  it("moves from the home page to a property page without loading the site again", async () => {
    renderAppAt(`${LIVE_BASE}${SITE_SEARCH}`);
    fireEvent.click(await screen.findByRole("link", { name: /^Villa B/ }));

    expect(readPageHeading()).toBe("Villa B");
    expect(fetchPublicWebsiteRenderModel).toHaveBeenCalledTimes(1);
  });

  it("shows the not found page, not the previous site, while another site's property loads", async () => {
    renderAppAt(`${LIVE_BASE}/properties/villa-b`);
    await waitForPropertyPage();
    fetchPublicWebsiteRenderModel.mockReturnValue(new Promise(() => {}));
    mockTemplateProps.length = 0;

    await moveTo("/website-live/b.example/properties/villa-b");

    expect(screen.getByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(mockTemplateProps.length).toBe(0);
  });

  it("shows the not found page once a refresh no longer serves the property", async () => {
    renderAppAt(`${LIVE_BASE}/properties/villa-b${SITE_SEARCH}`);
    await waitForPropertyPage();

    fetchPublicWebsiteRenderModel.mockResolvedValue(renderPayload);
    mockTemplateProps.length = 0;
    await sendSiteUpdate({ siteId: SITE_ID });

    expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(mockTemplateProps.filter((props) => props.activePageKey === "main").length).toBe(0);
  });
});

describe("the booking panel on the property page of an Elite website", () => {
  const readQuoteBody = () => JSON.parse(globalThis.fetch.mock.calls[0][1].body);

  beforeEach(() => {
    process.env.REACT_APP_DIRECT_BOOKING_WEBSITE_SURFACE = "true";
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSiteProperties(SITE_HOST_PAYLOAD));
  });

  it.each([
    ["the other property", "villa-b", "property-b", { propertyId: "property-b" }],
    ["the main property", "villa-a", renderPayload.site.propertyId, {}],
  ])("quotes %s with the stay of the query and links its request with it", async (_, slug, propertyId, fields) => {
    globalThis.fetch = jest.fn().mockResolvedValue(quoteResponse(propertyId));
    renderAppAt(`/properties/${slug}?${STAY_QUERY}`);

    expect(await screen.findByRole("link", { name: "Request to book" })).toHaveAttribute(
      "href",
      `/properties/${slug}/request?${STAY_QUERY}`
    );
    expect(readQuoteBody()).toEqual({
      siteId: SITE_ID,
      ...fields,
      checkIn: "2099-01-10",
      checkOut: "2099-01-14",
      guests: 3,
      currency: "EUR",
      session: expect.objectContaining({ source: "standalone_site" }),
    });
  });

  it("quotes and links no more guests than the property takes", async () => {
    const quote = JSON.parse(await quoteResponse("property-b").text());
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ...quote, guestCount: 4 }),
    });
    renderAppAt("/properties/villa-b?checkIn=2099-01-10&checkOut=2099-01-14&guests=9");

    expect(await screen.findByRole("link", { name: "Request to book" })).toHaveAttribute(
      "href",
      "/properties/villa-b/request?checkIn=2099-01-10&checkOut=2099-01-14&guests=4"
    );
    expect(readQuoteBody().guests).toBe(4);
    expect(document.querySelector(".stepperValue").textContent).toBe("4");
    expect(lastTemplateProps().sitePropertyPage.booking.key).toBe(
      "property-b?checkIn=2099-01-10&checkOut=2099-01-14&guests=4"
    );
  });

  it("quotes the request page with no more guests than the property takes", async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(quoteResponse("property-b"));
    renderAppAt("/properties/villa-b/request?checkIn=2099-01-10&checkOut=2099-01-14&guests=9");
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());

    expect(readQuoteBody().guests).toBe(4);
    expect(lastTemplateProps().sitePropertyPage.stay.guests).toBe(4);
    expect(lastTemplateProps().sitePropertyPage.propertyHref).toBe(
      "/properties/villa-b?checkIn=2099-01-10&checkOut=2099-01-14&guests=4"
    );
  });

  it("quotes the next property afresh when the guest moves to it", async () => {
    fetchPublicWebsiteRenderModel.mockResolvedValue(withSiteProperties(SITE_HOST_PAYLOAD, [...SITE_PROPERTIES, VILLA_C]));
    globalThis.fetch = jest.fn(async (_, { body }) => quoteResponse(JSON.parse(body).propertyId));
    renderAppAt(`/properties/villa-b?${STAY_QUERY}`);
    await screen.findByRole("link", { name: "Request to book" });
    fireEvent.click(screen.getByRole("button", { name: "Add a guest" }));

    await moveTo(`/properties/villa-c?${STAY_QUERY}`);

    expect(await screen.findByRole("link", { name: "Request to book" })).toHaveAttribute(
      "href",
      `/properties/villa-c/request?${STAY_QUERY}`
    );
    expect(document.querySelector(".stepperValue").textContent).toBe("3");
    expect(JSON.parse(globalThis.fetch.mock.calls.at(-1)[1].body).propertyId).toBe("property-c");
  });

  it("stops the quote and shows the not found page once a refresh no longer serves the property", async () => {
    globalThis.fetch = jest.fn().mockReturnValue(new Promise(() => {}));
    renderAppAt(`/properties/villa-b?${STAY_QUERY}`);
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledTimes(1));

    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties(SITE_HOST_PAYLOAD, [SITE_PROPERTIES[0], VILLA_C])
    );
    await sendSiteUpdate({ domain: "localhost" });

    expect(await screen.findByText(NOT_FOUND_TEXT)).toBeInTheDocument();
    expect(globalThis.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it("shows a long title in full and no booking panel when the site has no quote panel", async () => {
    const longTitle = `Villa B ${"by the quiet rice fields of the valley ".repeat(3).trim()}`;
    const longProperty = { ...VILLA_B_SNAPSHOT, property: { ...VILLA_B_SNAPSHOT.property, title: longTitle } };
    const villaB = { ...SITE_PROPERTIES[1], propertySnapshot: longProperty };
    const contentOverrides = { ...SITE_HOST_PAYLOAD.contentOverrides, visibility: { quotePanel: false } };
    fetchPublicWebsiteRenderModel.mockResolvedValue(
      withSiteProperties({ ...SITE_HOST_PAYLOAD, contentOverrides }, [SITE_PROPERTIES[0], villaB])
    );
    renderAppAt(`/properties/villa-b?${STAY_QUERY}`);
    await waitForPropertyPage();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(readPageHeading()).toBe(longTitle);
    expect(screen.queryByLabelText("Check in")).toBeNull();
  });
});
