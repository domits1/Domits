import React from "react";
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "react-toastify";
import { LanguageContext } from "../../../../context/LanguageContext";
import WebsiteBuilderPage from "../WebsiteBuilderPage";
import { useWebsiteBuilderSiteProperties } from "../hooks/useWebsiteBuilderSiteProperties";
import { buildSitePropertyEntries } from "../websiteBuilderSiteProperties";
import { SITE_PROPERTY_NOT_LISTED_MESSAGE } from "../editor/websiteEditorSiteProperties";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { fetchWebsiteDrafts, upsertWebsiteDraft } from "../services/websiteDraftService";
import { WEBSITE_ENTITLEMENT_MULTI_PROPERTY, getWebsiteEntitlements } from "../services/websitePlanService";
import { runWebsitePreviewBuildWorkflow } from "../services/websitePreviewWorkflow";

jest.mock("react-toastify", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: () => "test-token" }));
jest.mock("../../services/hostTaskPropertyService", () => ({ fetchHostPropertySelectOptions: jest.fn() }));
jest.mock("../services/websiteDraftService", () => ({
  ...jest.requireActual("../services/websiteDraftService"),
  fetchWebsiteDrafts: jest.fn(),
  upsertWebsiteDraft: jest.fn(),
}));
jest.mock("../services/websitePlanService", () => ({
  ...jest.requireActual("../services/websitePlanService"),
  getWebsiteEntitlements: jest.fn(),
}));
jest.mock("../services/websitePreviewWorkflow", () => ({
  ...jest.requireActual("../services/websitePreviewWorkflow"),
  runWebsitePreviewBuildWorkflow: jest.fn(),
}));
jest.mock("../analytics/websiteBuildAnalytics", () => ({
  ...jest.requireActual("../analytics/websiteBuildAnalytics"),
  waitForNextPaint: async () => {},
}));
jest.mock("../analytics/websiteAnalyticsService", () => ({
  recordWebsiteHostAnalyticsEventSafely: jest.fn(),
  recordWebsiteHostAnalyticsEventWithRetry: jest.fn(),
}));
jest.mock("../rendering/WebsiteTemplatePreview", () => ({
  __esModule: true,
  default: function WebsiteTemplatePreviewStub() {
    return <div data-testid="template-preview" />;
  },
}));

const listing = (value, title, status = "ACTIVE") => ({ value, title, status });
const VILLA = listing("villa", "Villa Anavaya");
const GARDEN = listing("garden", "Garden House");
const BEACH = listing("beach", "Beach Hut");
const LOFT = listing("loft", "City Loft", "INACTIVE");
const LISTINGS = [VILLA, GARDEN, BEACH, LOFT];
const ELITE_PLAN = ["website.basic", WEBSITE_ENTITLEMENT_MULTI_PROPERTY];
const CREATED = Object.freeze({
  id: "draft-1",
  propertyId: "villa",
  templateKey: "panorama-landing",
  status: "DRAFT",
  contentOverrides: {},
  themeOverrides: {},
});

const renderBuilder = () =>
  render(
    <LanguageContext.Provider value={{ language: "en" }}>
      <MemoryRouter initialEntries={["/?propertyId=villa"]}>
        <Routes>
          <Route path="/" element={<WebsiteBuilderPage />} />
          <Route path="/hostdashboard/website/:propertyId" element={<p>Editor page</p>} />
        </Routes>
      </MemoryRouter>
    </LanguageContext.Provider>
  );
const findPropertiesStep = async () =>
  (await screen.findByRole("heading", { name: "Choose your properties" })).closest("section");
const chosenTitles = (step) =>
  within(within(step).getByRole("list", { name: "Properties on your website" }))
    .getAllByRole("listitem")
    .map((row) => row.firstChild.textContent);
const click = (step, name) => fireEvent.click(within(step).getByRole("button", { name }));

beforeEach(() => {
  jest.clearAllMocks();
  getWebsiteEntitlements.mockResolvedValue(ELITE_PLAN);
  fetchWebsiteDrafts.mockResolvedValue([]);
  fetchHostPropertySelectOptions.mockResolvedValue(LISTINGS);
  runWebsitePreviewBuildWorkflow.mockResolvedValue({ site: { title: "Villa Anavaya" } });
  upsertWebsiteDraft.mockImplementation(async (payload) => ({ ...CREATED, ...payload }));
});

describe("choosing the properties of an Elite website while creating it", () => {
  it("keeps the main property first, adds live listings in the chosen order and creates the website with them", async () => {
    renderBuilder();
    const step = await findPropertiesStep();

    expect(within(step).getByText("Not live on Domits").closest("li")).toHaveTextContent("City Loft");
    expect(within(step).getByRole("button", { name: "Add City Loft" })).toBeDisabled();
    click(step, "Add Garden House");
    click(step, "Add Beach Hut");
    click(step, "Remove Garden House");
    click(step, "Add Garden House");
    click(step, "Move Garden House up");
    expect(chosenTitles(step)).toEqual(["Villa Anavaya", "Garden House", "Beach Hut"]);

    click(step, "Build my website");

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Website built and ready for review."));
    expect(upsertWebsiteDraft).toHaveBeenCalledTimes(1);
    expect(upsertWebsiteDraft.mock.calls[0][0]).toMatchObject({
      propertyId: "villa",
      templateKey: "panorama-landing",
      status: "DRAFT",
      contentOverrides: {
        siteProperties: [
          { propertyId: "villa", slug: "villa-anavaya" },
          { propertyId: "garden", slug: "garden-house" },
          { propertyId: "beach", slug: "beach-hut" },
        ],
      },
      themeOverrides: {},
    });
    expect(fetchHostPropertySelectOptions).toHaveBeenCalledTimes(2);
  });

  it("creates the website of an Elite host who adds nothing with one property, without checking the listings again", async () => {
    renderBuilder();
    click(await findPropertiesStep(), "Build my website");

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(upsertWebsiteDraft).toHaveBeenCalledTimes(1);
    expect(fetchHostPropertySelectOptions).toHaveBeenCalledTimes(1);
  });

  it("shows no properties step to an Essentials host and creates the website from the template step", async () => {
    getWebsiteEntitlements.mockResolvedValue(["website.basic"]);
    renderBuilder();
    const templateStep = (await screen.findByRole("heading", { name: "Your website type" })).closest("section");

    fireEvent.click(await within(templateStep).findByRole("button", { name: "Build my website" }));

    await waitFor(() => expect(upsertWebsiteDraft).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("heading", { name: "Choose your properties" })).toBeNull();
  });

  it("stops adding at 99 more properties", async () => {
    const others = Array.from({ length: 100 }, (_, index) => listing(`other-${index}`, `Listing ${index}`));
    fetchHostPropertySelectOptions.mockResolvedValue([VILLA, ...others]);
    renderBuilder();
    const step = await findPropertiesStep();

    others.slice(0, 99).forEach(({ title }) => fireEvent.click(within(step).getByLabelText(`Add ${title}`)));

    expect(chosenTitles(step)).toHaveLength(100);
    expect(within(step).getByRole("button", { name: "Add Listing 99" })).toBeDisabled();
    expect(within(step).getByText("A website can show at most 100 properties.")).toBeInTheDocument();
  });

  it("finds a listing by name in a long list, to add it or remove it", async () => {
    const others = Array.from({ length: 14 }, (_, index) => listing(`other-${index}`, `Listing ${index}`));
    fetchHostPropertySelectOptions.mockResolvedValue([VILLA, ...others, listing("sea", "Séa View")]);
    renderBuilder();
    const step = await findPropertiesStep();
    others.slice(0, 11).forEach(({ title }) => click(step, `Add ${title}`));
    const search = (value) => fireEvent.change(within(step).getByLabelText("Find a listing"), { target: { value } });

    search(" LISTING 1");

    expect(chosenTitles(step)).toEqual(["Villa Anavaya", "Listing 1", "Listing 10"]);
    expect(within(step).queryByRole("button", { name: "Move Listing 10 up" })).toBeNull();
    expect(within(step).getByRole("button", { name: "Add Listing 11" })).toBeInTheDocument();
    expect(within(step).queryByRole("button", { name: "Add Séa View" })).toBeNull();
    click(step, "Remove Listing 10");
    search("sea");
    expect(chosenTitles(step)).toEqual(["Villa Anavaya"]);
    expect(within(step).getByRole("button", { name: "Add Séa View" })).toBeEnabled();
    search("zzz");
    expect(within(step).getByText("No listing matches this search.")).toBeInTheDocument();
  });

  it.each([
    [
      "a chosen listing went offline",
      () => Promise.resolve([VILLA, listing("garden", "Garden House", "INACTIVE"), BEACH]),
      "Not live on Domits anymore: Garden House. Remove it to create your website.",
    ],
    [
      "the listings cannot be read",
      () => Promise.reject(new Error("Failed to load your properties.")),
      "We could not check your listings. Try again in a moment.",
    ],
  ])("creates nothing and says so when %s before creating", async (_, recheck, message) => {
    renderBuilder();
    const step = await findPropertiesStep();
    click(step, "Add Garden House");
    fetchHostPropertySelectOptions.mockImplementationOnce(recheck);

    click(step, "Build my website");

    expect(await within(step).findByRole("alert")).toHaveTextContent(message);
    expect(runWebsitePreviewBuildWorkflow).not.toHaveBeenCalled();
    expect(upsertWebsiteDraft).not.toHaveBeenCalled();
  });

  it("refreshes the preview of a website that already has a list in one write, and keeps that list when the server refuses it", async () => {
    let stored = null;
    upsertWebsiteDraft.mockImplementation(async (payload) => {
      if (payload.contentOverrides.siteProperties?.some(({ propertyId }) => propertyId === "beach")) {
        throw new Error("You must be the owner of the property to access it.");
      }
      stored = { ...CREATED, ...payload };
      return stored;
    });
    renderBuilder();
    const step = await findPropertiesStep();
    click(step, "Add Garden House");
    click(step, "Build my website");
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    const savedList = stored.contentOverrides.siteProperties;
    expect(savedList.map(({ propertyId }) => propertyId)).toEqual(["villa", "garden"]);

    click(step, "Add Beach Hut");
    fireEvent.click(screen.getByRole("button", { name: "Refresh preview" }));

    expect(await screen.findByText(SITE_PROPERTY_NOT_LISTED_MESSAGE)).toBeInTheDocument();
    expect(upsertWebsiteDraft).toHaveBeenCalledTimes(2);
    expect(upsertWebsiteDraft.mock.calls[1][0].contentOverrides.siteProperties).toHaveLength(3);
    expect(stored.contentOverrides.siteProperties).toBe(savedList);
    expect(screen.getByRole("button", { name: "Open editor" })).toBeDisabled();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  it("locks the listing, the steps and Open editor until the whole build is done", async () => {
    let finishSave;
    fetchWebsiteDrafts.mockResolvedValue([{ ...CREATED, id: "draft-2", propertyId: "beach" }]);
    upsertWebsiteDraft.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        })
    );
    renderBuilder();
    const step = await findPropertiesStep();
    click(step, "Add Garden House");

    click(step, "Build my website");

    await waitFor(() => expect(upsertWebsiteDraft).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText("Listing")).toBeDisabled();
    expect(within(step).getByRole("button", { name: "Building preview..." })).toBeDisabled();
    expect(within(step).getByRole("button", { name: "Remove Garden House" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Refresh preview" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Open editor" }));
    fireEvent.click(screen.getByRole("tab", { name: "My websites" }));
    fireEvent.click(await screen.findByRole("button", { name: "Open editor" }));
    expect(screen.queryByText("Editor page")).toBeNull();

    await act(async () => finishSave(CREATED));
    fireEvent.click(screen.getByRole("button", { name: "Open editor" }));
    expect(await screen.findByText("Editor page")).toBeInTheDocument();
  });

  it("keeps Open editor locked while a refresh checks the listings again", async () => {
    renderBuilder();
    const step = await findPropertiesStep();
    click(step, "Add Garden House");
    click(step, "Build my website");
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    fetchHostPropertySelectOptions.mockReturnValueOnce(new Promise(() => {}));

    fireEvent.click(screen.getByRole("button", { name: "Refresh preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Open editor" }));

    expect(screen.getByRole("button", { name: "Open editor" })).toBeDisabled();
    expect(screen.queryByText("Editor page")).toBeNull();
  });

  it("locks the template step of an Essentials host until the website is saved", async () => {
    getWebsiteEntitlements.mockResolvedValue(["website.basic"]);
    upsertWebsiteDraft.mockReturnValueOnce(new Promise(() => {}));
    renderBuilder();
    const templateStep = (await screen.findByRole("heading", { name: "Your website type" })).closest("section");

    fireEvent.click(await within(templateStep).findByRole("button", { name: "Build my website" }));

    await waitFor(() => expect(upsertWebsiteDraft).toHaveBeenCalledTimes(1));
    expect(within(templateStep).getByRole("button", { name: "Build my website" })).toBeDisabled();
  });

  it("creates one website for a double click", async () => {
    renderBuilder();
    const step = await findPropertiesStep();
    click(step, "Add Garden House");

    const build = within(step).getByRole("button", { name: "Build my website" });
    act(() => {
      build.click();
      build.click();
    });

    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(runWebsitePreviewBuildWorkflow).toHaveBeenCalledTimes(1);
    expect(upsertWebsiteDraft).toHaveBeenCalledTimes(1);
  });
});

describe("the properties chosen in the builder", () => {
  it("start again when the main listing changes", () => {
    const { result, rerender } = renderHook(
      ({ mainPropertyId }) => useWebsiteBuilderSiteProperties({ mainPropertyId, listings: LISTINGS }),
      { initialProps: { mainPropertyId: "villa" } }
    );
    act(() => result.current.addListing("garden"));
    expect(result.current.chosenListings).toEqual([GARDEN]);

    rerender({ mainPropertyId: "garden" });

    expect(result.current.chosenListings).toEqual([]);
  });

  it("never take the main listing, a listing twice or a listing that is not live", () => {
    const { result } = renderHook(() =>
      useWebsiteBuilderSiteProperties({ mainPropertyId: "villa", listings: LISTINGS })
    );

    act(() => {
      result.current.addListing("villa");
      result.current.addListing("loft");
      result.current.addListing("beach");
      result.current.addListing("beach");
    });

    expect(result.current.chosenListings).toEqual([BEACH]);
  });

  it("get a different address for each listing with the same name", () => {
    expect(
      buildSitePropertyEntries([VILLA, listing("a", "Villa Anavaya"), listing("b", "Villa Anavaya")]).map(
        ({ slug }) => slug
      )
    ).toEqual(["villa-anavaya", "villa-anavaya-2", "villa-anavaya-3"]);
  });
});
