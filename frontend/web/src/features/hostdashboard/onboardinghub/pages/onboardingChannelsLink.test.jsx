import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HostOnboardingEnterprise from "./HostOnboardingEnterprise";
import HostOnboardingHub from "./HostOnboardingHub";
import * as onboardingStatusService from "../services/onboardingStatusService";

jest.mock("../services/onboardingStatusService");

const STATUS = { complete: false, scope: "account" };

const mockStatusChecks = () => {
  const checks = Object.keys(onboardingStatusService).filter((name) => name.startsWith("check"));
  checks.forEach((name) => onboardingStatusService[name].mockResolvedValue(STATUS));
  onboardingStatusService.checkAnyPropertyListedStatus.mockReturnValue(STATUS);
  onboardingStatusService.checkListPropertyStatus.mockReturnValue(STATUS);
  onboardingStatusService.computeIsGoLiveReady.mockReturnValue(false);
  onboardingStatusService.fetchHostProperties.mockResolvedValue([{ propertyId: "property-1", title: "Canal House" }]);
};

const renderPage = (Page) =>
  render(
    <MemoryRouter>
      <Page />
    </MemoryRouter>
  );

describe("the Connect Channels step of the onboarding wizard", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockStatusChecks();
  });

  test("links to the distribution page in the enterprise wizard", async () => {
    renderPage(HostOnboardingEnterprise);

    const link = (await screen.findByText("Connect Channels")).closest("a");

    expect(link).toHaveAttribute("href", "/hostdashboard/distribution");
  });

  test("links to the distribution page in the host wizard", async () => {
    renderPage(HostOnboardingHub);

    const link = (await screen.findByText("Connect Channels")).closest("a");

    expect(link).toHaveAttribute("href", "/hostdashboard/distribution");
  });
});
