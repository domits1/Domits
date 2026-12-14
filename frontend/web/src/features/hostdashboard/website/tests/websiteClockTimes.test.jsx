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
import { buildEliteFacts } from "../rendering/templates/elite/eliteSitePageContent";

jest.mock("../rendering/booking/QuoteAvailabilitySection", () => ({
  __esModule: true,
  default: function QuoteAvailabilitySectionStub() {
    return <div data-testid="quote-availability" />;
  },
}));

const STORED_TIMES = {
  checkIn: { from: "09:00:00", till: "18:00:00" },
  checkOut: { from: "08:00:00", till: "10:45:00" },
};

const buildModel = (checkIn = STORED_TIMES) =>
  buildWebsiteTemplateModel({
    propertyDetails: { ...renderPayload.propertySnapshot, checkIn },
    summaryProperty: null,
  });

const listShownHouseRules = (stay) =>
  listRequestHouseRules({ rules: [], checkInTime: stay.checkInTime, checkOutTime: stay.checkOutTime });

describe("check-in and check-out times on published websites", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-09T10:00:00Z"));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("shows the check-out time, not the late check-out time, as HH:MM on the Panorama site", () => {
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
    expect(container.textContent).not.toMatch(/10:45|18:00/);
    expect(container.textContent).not.toMatch(/\d{2}:\d{2}:\d{2}/);
  });

  it("writes the check-out time in the house rules of the request page", () => {
    expect(listShownHouseRules(buildModel().stay)).toEqual(["Check-in from 09:00", "Check-out by 08:00"]);
  });

  it("writes the check-out time on the Elite facts row and in the arrival text", () => {
    const model = buildModel();

    expect(buildEliteFacts(model.stay)).toContainEqual({
      id: "arrival",
      label: "Check-in / out",
      value: "09:00 · 08:00",
    });
    expect(model.journeyStops[0].description).toBe("check-in 09:00 and check-out 08:00");
  });

  it("shows the late check-out time when the listing stores no check-out time, as the server reads it", () => {
    expect(listShownHouseRules(buildModel({ checkOut: { till: "11:00:00" } }).stay)).toEqual(["Check-out by 11:00"]);
  });

  it("leaves the check-out line out when the listing has no check-out time", () => {
    const { stay } = buildModel({ checkIn: { from: "15:00:00" }, checkOut: { from: " ", till: "" } });

    expect(listShownHouseRules(stay)).toEqual(["Check-in from 15:00"]);
    expect(buildEliteFacts(stay)).toContainEqual({ id: "arrival", label: "Check-in", value: "15:00" });
  });

  it("keeps the house rules fingerprint equal to the one the backend builds from the stored times", () => {
    const { checkInLabel, checkOutLabel } = buildModel().stay;

    const frontendFingerprint = fingerprintRequestHouseRules({ rules: [], checkInLabel, checkOutLabel });
    const backendFingerprint = fingerprintGuestHouseRules(listGuestHouseRules({ rules: [], checkIn: STORED_TIMES }));

    expect(frontendFingerprint).toBe(backendFingerprint);
    expect(backendFingerprint).toBe(fingerprintGuestHouseRules(["checkIn=09:00:00", "checkOut=08:00:00"]));
  });
});
