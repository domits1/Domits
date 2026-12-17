import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import { applyWebsiteDraftContentOverrides } from "../rendering/websiteDraftContentOverrides";
import { WebsiteTemplateSurface } from "../rendering/WebsiteTemplatePreview";

jest.mock("../services/websiteVisitorId", () => ({
  getOrCreateVisitorId: () => "visitor-test",
}));

const GUEST_TEXT = {
  en: "Select your dates to see availability and the price of your stay.",
  nl: "Kies je data om de beschikbaarheid en de prijs van je verblijf te zien.",
  de: "Wähle deine Reisedaten, um Verfügbarkeit und Preis deines Aufenthalts zu sehen.",
  es: "Elige tus fechas para ver la disponibilidad y el precio de tu estancia.",
};
const DEVELOPER_TEXT = /Imported external bookings|No external bookings|Live quote requests|PMS/;
const ELITE_SITE_PAGES = { gallery: { enabled: true }, accommodation: { enabled: true }, contact: { enabled: true } };

const buildSiteModel = (contentOverrides = {}, propertySnapshot = renderPayload.propertySnapshot) =>
  applyWebsiteDraftContentOverrides(
    buildWebsiteTemplateModel({ propertyDetails: propertySnapshot, summaryProperty: null }),
    { ...renderPayload.contentOverrides, ...contentOverrides },
    "panorama-landing"
  );

const renderLiveSite = (model) =>
  render(
    <MemoryRouter>
      <WebsiteTemplateSurface
        templateId="panorama-landing"
        model={model}
        showContactWidget={false}
        showBrowserChrome={false}
        quoteContext={{ siteId: renderPayload.site.id }}
      />
    </MemoryRouter>
  );

describe("the text above the calendar of a public site", () => {
  it("is the guest text on an Essentials site", async () => {
    const { container } = renderLiveSite(buildSiteModel());

    expect(await screen.findByText(GUEST_TEXT.en)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(DEVELOPER_TEXT);
  });

  it("is the guest text on an Elite site with site pages", async () => {
    const { container } = renderLiveSite(buildSiteModel({ sitePages: ELITE_SITE_PAGES }));

    expect(await screen.findByText(GUEST_TEXT.en)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(DEVELOPER_TEXT);
  });

  it("is the guest text when the listing has blocked or imported dates", () => {
    const propertySnapshot = {
      ...renderPayload.propertySnapshot,
      calendarAvailability: { externalBlockedDates: ["2030-01-02"], syncedSourceCount: 1 },
    };

    expect(buildSiteModel({}, propertySnapshot).calendarSection.description).toBe(GUEST_TEXT.en);
  });

  it("is the description the host wrote when there is one", async () => {
    renderLiveSite(buildSiteModel({ calendarDescription: "Book early for the summer weeks." }));

    expect(await screen.findByText("Book early for the summer weeks.")).toBeInTheDocument();
    expect(screen.queryByText(GUEST_TEXT.en)).toBeNull();
  });

  it.each([
    "Imported external bookings and PMS blocked or booked dates are shown below. Live quote requests still validate current availability before a guest can continue.",
    "No external bookings or PMS blocked or booked dates have been imported yet. Live quote requests still validate current availability before a guest can continue.",
    "  No external bookings or PMS blocked or booked dates have been imported yet.\n Live quote requests still validate current availability before a guest can continue. ",
    "Live quote requests still validate current availability before a guest can continue.",
  ])("is the guest text when the saved description is the old developer text %#", async (savedText) => {
    const { container } = renderLiveSite(buildSiteModel({ calendarDescription: savedText }));

    expect(await screen.findByText(GUEST_TEXT.en)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(DEVELOPER_TEXT);
  });

  it.each([
    ["en", "See which dates are still available for your stay."],
    ["nl", "Bekijk welke data nog beschikbaar zijn voor je verblijf."],
    ["de", "Sieh nach, welche Daten für deinen Aufenthalt noch frei sind."],
    ["es", "Consulta qué fechas siguen disponibles para tu estancia."],
  ])("is the read-only guest text in %p when the site has no price panel", async (locale, text) => {
    const model = buildWebsiteTemplateModel({ propertyDetails: renderPayload.propertySnapshot, locale });
    renderLiveSite({ ...model, visibility: { ...model.visibility, quotePanel: false } });

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it.each([
    ["en", GUEST_TEXT.en],
    ["nl", GUEST_TEXT.nl],
    ["de", GUEST_TEXT.de],
    ["es", GUEST_TEXT.es],
    ["nl_NL", GUEST_TEXT.nl],
    ["DE-de", GUEST_TEXT.de],
    ["fr", GUEST_TEXT.en],
    ["", GUEST_TEXT.en],
    [undefined, GUEST_TEXT.en],
  ])("follows the site language %p", (locale, expectedText) => {
    const model = buildWebsiteTemplateModel({ propertyDetails: renderPayload.propertySnapshot, locale });

    expect(model.calendarSection.description).toBe(expectedText);
  });
});
