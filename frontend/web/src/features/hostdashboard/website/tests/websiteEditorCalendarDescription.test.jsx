import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import WebsiteEditorPage from "../WebsiteEditorPage";
import { fetchWebsiteDraftByPropertyId } from "../services/websiteDraftService";
import { fetchWebsiteSiteByPropertyId } from "../services/websiteSiteService";
import { fetchWebsitePropertyDetails } from "../services/websitePropertyService";
import { getWebsiteEntitlements } from "../services/websitePlanService";

jest.mock("react-toastify", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../services/websiteDraftService", () => ({
  ...jest.requireActual("../services/websiteDraftService"),
  fetchWebsiteDraftByPropertyId: jest.fn(),
  upsertWebsiteDraft: jest.fn(),
}));
jest.mock("../services/websiteSiteService", () => ({
  ...jest.requireActual("../services/websiteSiteService"),
  fetchWebsiteSiteByPropertyId: jest.fn(),
}));
jest.mock("../services/websitePropertyService", () => ({
  ...jest.requireActual("../services/websitePropertyService"),
  fetchWebsitePropertyDetails: jest.fn(),
}));
jest.mock("../services/websitePlanService", () => ({
  ...jest.requireActual("../services/websitePlanService"),
  getWebsiteEntitlements: jest.fn(),
}));
jest.mock("../rendering/WebsiteTemplatePreview", () => ({
  __esModule: true,
  default: function WebsiteTemplatePreviewStub() {
    return <output data-testid="editor-preview" />;
  },
}));

const GUEST_TEXT = "Select your dates to see availability and the price of your stay.";
const OLD_DEVELOPER_TEXT =
  "Imported external bookings and PMS blocked or booked dates are shown below. Live quote requests still validate current availability before a guest can continue.";

const renderEditorWithCalendarText = async (calendarDescription) => {
  const contentOverrides = { ...renderPayload.contentOverrides, calendarDescription };
  fetchWebsiteDraftByPropertyId.mockResolvedValue({
    id: "draft-1",
    propertyId: renderPayload.site.propertyId,
    templateKey: renderPayload.site.templateKey,
    status: "DRAFT",
    contentOverrides,
    themeOverrides: renderPayload.themeOverrides,
    publishedContentOverrides: contentOverrides,
    publishedThemeOverrides: renderPayload.themeOverrides,
  });
  render(
    <MemoryRouter initialEntries={[`/editor/${renderPayload.site.propertyId}`]}>
      <Routes>
        <Route path="/editor/:propertyId" element={<WebsiteEditorPage />} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByRole("button", { name: /^Calendar/ });
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: /^Calendar/ }));
};

beforeEach(() => {
  jest.clearAllMocks();
  getWebsiteEntitlements.mockResolvedValue(["website.basic", "website.booking"]);
  fetchWebsiteSiteByPropertyId.mockResolvedValue(null);
  fetchWebsitePropertyDetails.mockResolvedValue(renderPayload.propertySnapshot);
});

describe("the calendar text in the website editor", () => {
  it("shows the guest text instead of a saved old developer text", async () => {
    await renderEditorWithCalendarText(OLD_DEVELOPER_TEXT);

    expect(screen.getByDisplayValue(GUEST_TEXT)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(OLD_DEVELOPER_TEXT)).toBeNull();
  });

  it("shows the guest text instead of a saved old developer text while the listing still loads", async () => {
    fetchWebsitePropertyDetails.mockReturnValue(new Promise(() => {}));

    await renderEditorWithCalendarText(OLD_DEVELOPER_TEXT);

    expect(screen.getByDisplayValue(GUEST_TEXT)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(OLD_DEVELOPER_TEXT)).toBeNull();
  });

  it("keeps the calendar text the host wrote", async () => {
    await renderEditorWithCalendarText("Book early for the summer weeks.");

    expect(screen.getByDisplayValue("Book early for the summer weeks.")).toBeInTheDocument();
  });
});
