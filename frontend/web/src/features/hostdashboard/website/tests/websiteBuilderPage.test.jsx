import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageContext } from "../../../../context/LanguageContext";
import WebsiteBuilderPage from "../WebsiteBuilderPage";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { fetchWebsiteDrafts } from "../services/websiteDraftService";
import { getWebsiteEntitlements } from "../services/websitePlanService";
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

  it("says PUBLISHED when the website is live", async () => {
    fetchWebsiteSiteByPropertyId.mockResolvedValue({ site: { status: "PUBLISHED", publishedAt: 1757600000000 } });
    renderBuilder();

    const card = await badgeAfterTheLiveSiteIsRead();
    expect(card.getByText("PUBLISHED")).toBeInTheDocument();
    expect(card.queryByText("DRAFT")).toBeNull();
  });

  it.each([[{ site: { status: "PREVIEW", publishedAt: null } }], [null]])(
    "says DRAFT when the website is not live: %p",
    async (siteSummary) => {
      fetchWebsiteSiteByPropertyId.mockResolvedValue(siteSummary);
      renderBuilder();

      const card = await badgeAfterTheLiveSiteIsRead();
      expect(card.getByText("DRAFT")).toBeInTheDocument();
      expect(card.queryByText("PUBLISHED")).toBeNull();
    }
  );
});
