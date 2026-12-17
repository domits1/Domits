import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageContext } from "../../../../context/LanguageContext";
import WebsiteBuilderPage from "../WebsiteBuilderPage";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { fetchWebsiteDrafts } from "../services/websiteDraftService";
import { WEBSITE_ENTITLEMENT_MULTI_PROPERTY, getWebsiteEntitlements } from "../services/websitePlanService";
import { getWebsiteTemplateCopy } from "../websiteTemplates";
import { fetchWebsiteSiteByPropertyId } from "../services/websiteSiteService";
import { fetchWebsitePropertyDetails } from "../services/websitePropertyService";

jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: () => "test-token" }));
jest.mock("../../services/hostTaskPropertyService", () => ({ fetchHostPropertySelectOptions: jest.fn() }));
jest.mock("../services/websiteDraftService", () => ({
  ...jest.requireActual("../services/websiteDraftService"),
  fetchWebsiteDrafts: jest.fn(),
}));
jest.mock("../services/websitePlanService", () => ({
  ...jest.requireActual("../services/websitePlanService"),
  getWebsiteEntitlements: jest.fn(),
}));
jest.mock("../services/websiteSiteService", () => ({
  ...jest.requireActual("../services/websiteSiteService"),
  fetchWebsiteSiteByPropertyId: jest.fn(),
}));
jest.mock("../services/websitePropertyService", () => ({
  ...jest.requireActual("../services/websitePropertyService"),
  fetchWebsitePropertyDetails: jest.fn(),
}));
jest.mock("../analytics/websiteAnalyticsService", () => ({
  recordWebsiteHostAnalyticsEventSafely: jest.fn(),
  recordWebsiteHostAnalyticsEventWithRetry: jest.fn(),
}));
jest.mock("../domains/WebsiteDomainPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("../rendering/WebsiteTemplatePreview", () => ({
  __esModule: true,
  default: function WebsiteTemplatePreviewStub() {
    return <div data-testid="template-preview" />;
  },
}));

const DRAFT = {
  id: "draft-1",
  propertyId: "villa",
  templateKey: "panorama-landing",
  status: "DRAFT",
  contentOverrides: {},
  themeOverrides: {},
};

const renderBuilder = (path = "/") =>
  render(
    <LanguageContext.Provider value={{ language: "en" }}>
      <MemoryRouter initialEntries={[path]}>
        <WebsiteBuilderPage />
      </MemoryRouter>
    </LanguageContext.Provider>
  );

beforeEach(() => {
  jest.clearAllMocks();
  getWebsiteEntitlements.mockResolvedValue(["website.basic"]);
  fetchHostPropertySelectOptions.mockResolvedValue([{ value: "villa", title: "Villa Anavaya", status: "ACTIVE" }]);
  fetchWebsiteDrafts.mockResolvedValue([DRAFT]);
  fetchWebsitePropertyDetails.mockResolvedValue({ title: "Villa Anavaya" });
});

describe("the status badge of a saved website", () => {
  const badgeAfterTheLiveSiteIsRead = async () => {
    const card = (await screen.findByTestId("template-preview")).closest("article");
    return within(card);
  };

  it.each([
    ["loads", { title: "Villa Anavaya" }],
    ["fails", new Error("listing unavailable")],
  ])("says PUBLISHED when the website is live and its listing preview %s", async (_outcome, listing) => {
    fetchWebsitePropertyDetails.mockImplementation(async () => {
      if (listing instanceof Error) throw listing;
      return listing;
    });
    fetchWebsiteSiteByPropertyId.mockResolvedValue({ site: { status: "PUBLISHED", publishedAt: 1757600000000 } });
    renderBuilder();

    const card = await badgeAfterTheLiveSiteIsRead();
    expect(card.getByText("PUBLISHED")).toBeInTheDocument();
    expect(card.queryByText("DRAFT")).toBeNull();
  });

  it("shows no status while the live site cannot be read", async () => {
    fetchWebsiteSiteByPropertyId.mockRejectedValue(new Error("network"));
    renderBuilder();

    const card = await badgeAfterTheLiveSiteIsRead();
    expect(card.queryByText("DRAFT")).toBeNull();
    expect(card.queryByText("PUBLISHED")).toBeNull();
  });

  it.each([[{ site: { status: "PREVIEW", publishedAt: null } }], [null]])(
    "says DRAFT when the website is not live: %p",
    async (siteSummary) => {
      fetchWebsiteDrafts.mockResolvedValue([{ ...DRAFT, status: "PUBLISHED" }]);
      fetchWebsiteSiteByPropertyId.mockResolvedValue(siteSummary);
      renderBuilder();

      const card = await badgeAfterTheLiveSiteIsRead();
      expect(card.getByText("DRAFT")).toBeInTheDocument();
      expect(card.queryByText("PUBLISHED")).toBeNull();
    }
  );
});

describe("the Website page text per plan", () => {
  const heading = (name) => screen.findByRole("heading", { name });

  beforeEach(() => {
    fetchWebsiteDrafts.mockResolvedValue([]);
  });

  it("speaks of several properties to an Elite host", async () => {
    getWebsiteEntitlements.mockResolvedValue(["website.basic", WEBSITE_ENTITLEMENT_MULTI_PROPERTY]);
    renderBuilder("/?propertyId=villa");

    expect(await heading("Choose your main listing")).toBeInTheDocument();
    expect(await heading("Build your own website for your listings")).toBeInTheDocument();
    expect(screen.getByText(/then add your other properties/)).toBeInTheDocument();
    expect(screen.queryByText(/one of your listings/)).toBeNull();
  });

  it("keeps the text about one listing for an Essentials host", async () => {
    renderBuilder("/?propertyId=villa");

    await screen.findAllByRole("link", { name: getWebsiteTemplateCopy("en").upgradeToElite });
    expect(await heading("Choose your listing")).toBeInTheDocument();
    expect(await heading("Build your own free website for one of your listings")).toBeInTheDocument();
    expect(screen.queryByText(/your other properties/)).toBeNull();
  });
});
