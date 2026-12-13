import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Auth } from "aws-amplify";
import { LanguageContext } from "../../../../context/LanguageContext";
import WebsiteBuilderPage from "../WebsiteBuilderPage";
import {
  DEFAULT_WEBSITE_TEMPLATE_ID,
  WEBSITE_TEMPLATE_OPTIONS,
  getWebsiteTemplateById,
  getWebsiteTemplateCopy,
  getWebsiteTemplateLabel,
  isWebsiteTemplateBuilderEnabled,
} from "../websiteTemplates";
import { getWebsiteTemplateRenderer } from "../rendering/templateRegistry";
import PanoramaLandingTemplate from "../rendering/templates/PanoramaLandingTemplate";
import ExperienceJourneyTemplate from "../rendering/templates/ExperienceJourneyTemplate";
import TrustSignalsTemplate from "../rendering/templates/TrustSignalsTemplate";
import { fetchWebsiteDrafts } from "../services/websiteDraftService";
import { runWebsitePreviewBuildWorkflow } from "../services/websitePreviewWorkflow";
import { WEBSITE_PLAN_REFRESH_INTERVAL_MS } from "../hooks/useWebsiteEntitlements";
import { WEBSITE_ENTITLEMENT_MULTI_PROPERTY, getWebsiteEntitlements } from "../services/websitePlanService";

jest.mock("../../../../services/getAccessToken", () => ({ getAccessToken: () => "test-token" }));
jest.mock("../../services/hostTaskPropertyService", () => ({
  fetchHostPropertySelectOptions: async () => [{ value: "test-property", title: "Test listing" }],
}));
jest.mock("../services/websiteDraftService", () => ({
  ...jest.requireActual("../services/websiteDraftService"),
  fetchWebsiteDrafts: jest.fn(),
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
jest.mock("../rendering/WebsiteTemplatePreview", () => ({
  __esModule: true,
  default: function WebsiteTemplatePreviewStub() {
    return <div data-testid="template-preview" />;
  },
}));
jest.mock("../analytics/websiteAnalyticsService", () => ({
  recordWebsiteHostAnalyticsEventSafely: jest.fn(),
  recordWebsiteHostAnalyticsEventWithRetry: jest.fn(),
}));

const ESSENTIALS_PLAN = ["website.basic", "website.booking"];
const ELITE_PLAN = [...ESSENTIALS_PLAN, WEBSITE_ENTITLEMENT_MULTI_PROPERTY];
const PLAN_PAGE = "/hostdashboard/settings/rate-plans/direct-booking-website";

const renderBuilder = (language = "en", entry = "/?propertyId=test-property") =>
  render(
    <LanguageContext.Provider value={{ language }}>
      <MemoryRouter initialEntries={[entry]}>
        <WebsiteBuilderPage />
      </MemoryRouter>
    </LanguageContext.Provider>
  );
const findTemplateStep = async (copy) => (await screen.findByRole("heading", { name: copy.title })).closest("section");
const planCard = (step, planCardId) => step.querySelector(`[data-plan-card="${planCardId}"]`);
const currentPick = (step, copy) => within(step).getByText(copy.currentPick).nextElementSibling;

beforeEach(() => {
  getWebsiteEntitlements.mockReset();
  fetchWebsiteDrafts.mockReset();
  fetchWebsiteDrafts.mockResolvedValue([]);
});

describe("the plan cards of the website builder", () => {
  it.each(["en", "nl", "de", "es"])(
    "selects Essentials for an Essentials host and links Elite to the plan page in %s",
    async (language) => {
      getWebsiteEntitlements.mockResolvedValue(ESSENTIALS_PLAN);
      const copy = getWebsiteTemplateCopy(language);
      renderBuilder(language);

      const step = await findTemplateStep(copy);
      const upgrade = await within(planCard(step, "elite")).findByRole("link", { name: copy.upgradeToElite });

      expect(step.querySelectorAll("[data-plan-card]")).toHaveLength(2);
      expect(upgrade).toHaveAttribute("href", PLAN_PAGE);
      expect(step).toHaveTextContent(copy.stepDescription);
      expect(
        within(step)
          .getAllByRole("link", { name: copy.upgradeToElite })
          .map((link) => link.getAttribute("href"))
      ).toEqual([PLAN_PAGE, PLAN_PAGE]);
      expect(planCard(step, "elite")).not.toHaveAttribute("aria-current");
      expect(planCard(step, "essentials")).toHaveAttribute("aria-current", "true");
      expect(currentPick(step, copy)).toHaveTextContent(/^Essentials$/);
    }
  );

  it("selects Elite for an Elite host and says the Elite plan includes Essentials", async () => {
    getWebsiteEntitlements.mockResolvedValue(ELITE_PLAN);
    const copy = getWebsiteTemplateCopy("en");
    renderBuilder();

    const step = await findTemplateStep(copy);
    await waitFor(() => expect(planCard(step, "elite")).toHaveAttribute("aria-current", "true"));

    expect(planCard(step, "essentials")).not.toHaveAttribute("aria-current");
    expect(planCard(step, "essentials")).toHaveTextContent(copy.includedInElite);
    expect(within(step).queryByRole("link", { name: copy.upgradeToElite })).toBeNull();
    expect(currentPick(step, copy)).toHaveTextContent(/^Elite$/);
  });

  it("keeps Essentials selected and Build my website off until the plan is read", async () => {
    let finishRead;
    getWebsiteEntitlements.mockReturnValue(new Promise((resolve) => (finishRead = resolve)));
    const copy = getWebsiteTemplateCopy("en");
    renderBuilder();

    const step = await findTemplateStep(copy);

    expect(planCard(step, "essentials")).toHaveAttribute("aria-current", "true");
    expect(planCard(step, "elite")).toHaveTextContent(copy.checkingPlan);
    expect(within(step).queryByRole("link", { name: copy.upgradeToElite })).toBeNull();
    expect(within(step).getByRole("button", { name: "Build my website" })).toBeDisabled();
    await act(async () => finishRead(ESSENTIALS_PLAN));
    expect(within(step).getByRole("button", { name: "Build my website" })).toBeEnabled();
  });

  it("shows Essentials once the plan is read again on a return to the tab after a downgrade elsewhere", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    getWebsiteEntitlements.mockResolvedValueOnce(ELITE_PLAN).mockResolvedValueOnce(ESSENTIALS_PLAN);
    const copy = getWebsiteTemplateCopy("en");
    renderBuilder();
    const step = await findTemplateStep(copy);
    await waitFor(() => expect(planCard(step, "elite")).toHaveAttribute("aria-current", "true"));

    now.mockReturnValue(1_000_000 + WEBSITE_PLAN_REFRESH_INTERVAL_MS);
    fireEvent.focus(window);

    await waitFor(() => expect(planCard(step, "essentials")).toHaveAttribute("aria-current", "true"));
    expect(planCard(step, "elite")).not.toHaveTextContent(copy.checkingPlan);
    expect(getWebsiteEntitlements).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it("keeps Essentials selected when the plan cannot be read, and reads it again on request", async () => {
    getWebsiteEntitlements
      .mockRejectedValueOnce(new Error("Website entitlements request failed (503)."))
      .mockResolvedValueOnce(ELITE_PLAN);
    const copy = getWebsiteTemplateCopy("en");
    renderBuilder();

    const step = await findTemplateStep(copy);
    const retry = await within(step).findByRole("button", { name: copy.retryPlan });

    expect(planCard(step, "essentials")).toHaveAttribute("aria-current", "true");
    expect(planCard(step, "elite")).toHaveTextContent(copy.planUnavailable);
    expect(within(step).getByRole("button", { name: "Build my website" })).toBeDisabled();

    fireEvent.click(retry);

    await waitFor(() => expect(planCard(step, "elite")).toHaveAttribute("aria-current", "true"));
    expect(getWebsiteEntitlements).toHaveBeenCalledTimes(2);
  });
});

describe("the template of a saved website", () => {
  const SAVED = [
    { id: "draft-1", propertyId: "property-1", templateKey: "panorama-landing", status: "DRAFT" },
    { id: "draft-2", propertyId: "property-2", templateKey: "trust-signals", status: "DRAFT" },
  ];

  it.each([
    ["an Elite host", () => Promise.resolve(ELITE_PLAN), ["Template: Elite", "Template: Trust Signals"]],
    ["an Essentials host", () => Promise.resolve(ESSENTIALS_PLAN), ["Template: Essentials", "Template: Trust Signals"]],
    [
      "a host whose plan cannot be read",
      () => Promise.reject(new Error("503")),
      ["Template: Website", "Template: Trust Signals"],
    ],
  ])("is named after the plan of %s for the template both plans build", async (_, readPlan, labels) => {
    getWebsiteEntitlements.mockImplementation(readPlan);
    fetchWebsiteDrafts.mockResolvedValue(SAVED);
    renderBuilder("en", "/");

    await waitFor(() => expect(screen.getAllByText(/^Template: /).map((label) => label.textContent)).toEqual(labels));
  });

  it.each([
    ["panorama-landing", "elite", "Elite"],
    ["panorama-landing", "essentials", "Essentials"],
    ["panorama-landing", null, "Website"],
    ["trust-signals", "elite", "Trust Signals"],
    ["experience-journey", null, "Experience Journey"],
  ])("labels %s for the plan %s as %s", (templateId, plan, label) => {
    expect(getWebsiteTemplateLabel(templateId, { plan })).toBe(label);
  });
});

it("offers Essentials as the only template and keeps the earlier templates for saved websites", () => {
  expect(WEBSITE_TEMPLATE_OPTIONS.map(({ id, name }) => [id, name])).toEqual([["panorama-landing", "Essentials"]]);
  expect(DEFAULT_WEBSITE_TEMPLATE_ID).toBe("panorama-landing");
  expect(isWebsiteTemplateBuilderEnabled("panorama-landing")).toBe(true);
  expect(getWebsiteTemplateRenderer(getWebsiteTemplateById("trust-signals").id)).toBe(TrustSignalsTemplate);
  expect(getWebsiteTemplateById("trust-signals").name).toBe("Trust Signals");
});

it.each([
  ["en", "Single-page website, basic customization and essential features", "Multi-everything website, advanced customization and elite features"],
  ["nl", "Website met één pagina, basisaanpassingen en essentiële functies", "Veelzijdige website, uitgebreide aanpassingsmogelijkheden en exclusieve functies"],
  ["de", "Website mit einer Seite, grundlegenden Anpassungsmöglichkeiten und wesentlichen Funktionen", "Vielseitige Website mit erweiterten Anpassungsmöglichkeiten und exklusiven Funktionen"],
  ["es", "Sitio web de una sola página, personalización básica y funciones esenciales", "Sitio web multifuncional, personalización avanzada y funciones exclusivas"],
])("names and describes both plans in %s", (language, essentials, elite) => {
  const { plans } = getWebsiteTemplateCopy(language);
  expect(plans).toEqual({
    essentials: { name: "Essentials", description: essentials },
    elite: { name: "Elite", description: elite },
  });
  expect(getWebsiteTemplateById("panorama-landing", language)).toMatchObject({ name: "Essentials", description: essentials });
});

it("preserves renderer lookup for saved drafts and published template keys", () => {
  expect(getWebsiteTemplateRenderer(getWebsiteTemplateById("panorama-landing").id)).toBe(PanoramaLandingTemplate);
  expect(getWebsiteTemplateRenderer(getWebsiteTemplateById("experience-journey").id)).toBe(ExperienceJourneyTemplate);
  expect(isWebsiteTemplateBuilderEnabled("experience-journey")).toBe(false);
  expect(getWebsiteTemplateById("unknown").id).toBe("panorama-landing");
  expect(getWebsiteTemplateCopy("unknown")).toEqual(getWebsiteTemplateCopy("en"));
});

it.each([
  ["an Essentials host", ESSENTIALS_PLAN],
  ["an Elite host", ELITE_PLAN],
])("saves the website of %s from the builder under the panorama-landing key", async (_, plan) => {
  getWebsiteEntitlements.mockResolvedValue(plan);
  runWebsitePreviewBuildWorkflow.mockResolvedValue({ site: { title: "Test listing" } });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "draft-1" }) });
  const sessionSpy = jest
    .spyOn(Auth, "currentSession")
    .mockResolvedValue({ getAccessToken: () => ({ getJwtToken: () => "test-token" }) });
  try {
    renderBuilder();
    await findTemplateStep(getWebsiteTemplateCopy("en"));
    await act(async () => {});

    fireEvent.click(screen.getByRole("button", { name: "Build my website" }));

    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    const [, request] = globalThis.fetch.mock.calls.find(([, options]) => options?.body);
    expect(JSON.parse(request.body)).toMatchObject({ propertyId: "test-property", templateKey: "panorama-landing" });
  } finally {
    globalThis.fetch = originalFetch;
    sessionSpy.mockRestore();
  }
});
