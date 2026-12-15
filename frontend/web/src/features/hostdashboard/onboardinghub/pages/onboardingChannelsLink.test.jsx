import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HostOnboardingEnterprise from "./HostOnboardingEnterprise";
import HostOnboardingHub from "./HostOnboardingHub";
import * as onboardingStatusService from "../services/onboardingStatusService";
import { loadChannexAccess } from "../../channexadmin/channexCertificationAccess";

jest.mock("../services/onboardingStatusService");
jest.mock("../../channexadmin/channexCertificationAccess", () => ({ loadChannexAccess: jest.fn() }));

const STATUS = { complete: false, scope: "account" };

const DISTRIBUTION = "/hostdashboard/distribution";
const HUB_BEFORE = "/hostdashboard/integrations-marketplace";
const ENTERPRISE_BEFORE = "/hostdashboard/calendar-pricing";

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

const findChannelsLink = async () => (await screen.findByText("Connect Channels")).closest("a");

describe.each([
  ["enterprise", HostOnboardingEnterprise, ENTERPRISE_BEFORE],
  ["host", HostOnboardingHub, HUB_BEFORE],
])("the Connect Channels step of the %s onboarding wizard", (_name, Page, destinationBefore) => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockStatusChecks();
  });

  test("links to the distribution page for a host with Channex access", async () => {
    loadChannexAccess.mockResolvedValue(true);
    renderPage(Page);

    const link = await findChannelsLink();

    await waitFor(() => expect(link).toHaveAttribute("href", DISTRIBUTION));
  });

  test("keeps the destination it had before for a host without Channex access", async () => {
    loadChannexAccess.mockResolvedValue(false);
    renderPage(Page);

    const link = await findChannelsLink();

    await waitFor(() => expect(loadChannexAccess).toHaveBeenCalled());
    expect(link).toHaveAttribute("href", destinationBefore);
  });

  test("keeps the destination it had before when the access check fails", async () => {
    loadChannexAccess.mockRejectedValue(new Error("offline"));
    renderPage(Page);

    const link = await findChannelsLink();

    await waitFor(() => expect(loadChannexAccess).toHaveBeenCalled());
    expect(link).toHaveAttribute("href", destinationBefore);
  });

  test("keeps the destination it had before until the access check answers", async () => {
    loadChannexAccess.mockReturnValue(new Promise(() => {}));
    renderPage(Page);

    const link = await findChannelsLink();

    expect(link).toHaveAttribute("href", destinationBefore);
  });
});
