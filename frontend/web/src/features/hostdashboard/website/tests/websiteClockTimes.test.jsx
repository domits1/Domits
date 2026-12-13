import React from "react";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import renderPayload from "../../../../../../../backend/prerender/__fixtures__/renderPayload.json";
import {
  fingerprintGuestHouseRules,
  listGuestHouseRules,
} from "../../../../../../../backend/functions/PropertyHandler/business/service/websiteGuestHouseRules";
import { buildWebsiteTemplateModel } from "../rendering/buildWebsiteTemplateModel";
import { WebsiteTemplateSurface } from "../rendering/WebsiteTemplatePreview";
import {
  fingerprintRequestHouseRules,
  listRequestHouseRules,
} from "../rendering/templates/elite/eliteSitePropertyRequestDetails";

jest.mock("../rendering/booking/QuoteAvailabilitySection", () => ({
  __esModule: true,
  default: function QuoteAvailabilitySectionStub() {
    return <div data-testid="quote-availability" />;
  },
}));

const STORED_TIMES = { checkIn: { from: "09:00:00" }, checkOut: { till: "08:00:00" } };

const buildModel = () =>
  buildWebsiteTemplateModel({
    propertyDetails: { ...renderPayload.propertySnapshot, checkIn: STORED_TIMES },
    summaryProperty: null,
  });

describe("check-in and check-out times on published websites", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-09T10:00:00Z"));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows stored times as HH:MM on the Panorama site", () => {
    const model = buildModel();

    const { container } = render(
      <MemoryRouter>
        <WebsiteTemplateSurface
          templateId={renderPayload.site.templateKey}
          model={model}
          showContactWidget={false}
          showBrowserChrome={false}
        />
      </MemoryRouter>
    );

    expect(container.textContent).toContain("09:00");
    expect(container.textContent).toContain("08:00");
    expect(container.textContent).not.toMatch(/\d{2}:\d{2}:\d{2}/);
  });

  it("shows stored times as HH:MM in the house rules of the request page", () => {
    const { checkInLabel, checkOutLabel } = buildModel().stay;

    const rules = listRequestHouseRules({ rules: [], checkInLabel, checkOutLabel });

    expect(rules).toEqual(["Check-in from 09:00", "Check-out by 08:00"]);
  });

  it("keeps the house rules fingerprint equal to the one the backend builds from the stored times", () => {
    const { checkInLabel, checkOutLabel } = buildModel().stay;

    const frontendFingerprint = fingerprintRequestHouseRules({ rules: [], checkInLabel, checkOutLabel });
    const backendFingerprint = fingerprintGuestHouseRules(listGuestHouseRules({ rules: [], checkIn: STORED_TIMES }));

    expect(frontendFingerprint).toBe(backendFingerprint);
  });
});
