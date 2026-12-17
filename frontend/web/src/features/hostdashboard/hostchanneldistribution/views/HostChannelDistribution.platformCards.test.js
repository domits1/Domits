import React from "react";
import { render, screen } from "@testing-library/react";
import HostChannelDistribution from "./HostChannelDistribution";
import { getChannexStatus } from "../services/channexDistributionService";
import { getHostListings } from "../services/hostDistributionApi";

jest.mock("../../../../hooks/useFetchUser", () => ({ __esModule: true, default: () => "user-1" }));
jest.mock("../services/channexDistributionService");
jest.mock("../services/hostDistributionApi");

// The view reads the flag from the service module at render time, so tests flip it on the mocked module.
const hostApi = jest.requireMock("../services/hostDistributionApi");

describe("HostChannelDistribution with MOCK_HOST_DISTRIBUTION_ENABLED", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    hostApi.MOCK_HOST_DISTRIBUTION_ENABLED = false;
    jest.spyOn(console, "error").mockImplementation(() => {});
    getHostListings.mockResolvedValue({
      listings: [
        {
          propertyId: "p1",
          title: "Canal House",
          distribution: { status: "READY", missing: [] },
          channels: [{ otaCode: "BookingCom", label: "LIVE" }],
        },
      ],
    });
  });

  afterEach(() => {
    hostApi.MOCK_HOST_DISTRIBUTION_ENABLED = false;
  });

  test("with the flag off, shows no platform cards and asks for no listings", async () => {
    getChannexStatus.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));

    render(<HostChannelDistribution />);

    expect(await screen.findByText("No channel connected yet")).toBeInTheDocument();
    expect(getChannexStatus).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(getHostListings).not.toHaveBeenCalled();
  });

  test("with the flag on, shows the platform cards to a host who has no Channex account yet", async () => {
    hostApi.MOCK_HOST_DISTRIBUTION_ENABLED = true;

    render(<HostChannelDistribution />);

    expect(await screen.findByText("Booking.com")).toBeInTheDocument();
    expect(screen.getAllByRole("switch")).toHaveLength(8);
    expect(screen.queryByText("No channel connected yet")).not.toBeInTheDocument();
  });

  test("with the flag on, the legacy status is never requested and nothing account-level shows", async () => {
    hostApi.MOCK_HOST_DISTRIBUTION_ENABLED = true;
    getChannexStatus.mockResolvedValue({ status: "CONNECTED", displayName: "Channex" });

    render(<HostChannelDistribution />);

    expect(await screen.findByText("Booking.com")).toBeInTheDocument();
    expect(getChannexStatus).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Your Channex account is connected.")).not.toBeInTheDocument();
  });

  test("with the flag on, the account-level + Add channel button is not shown", async () => {
    hostApi.MOCK_HOST_DISTRIBUTION_ENABLED = true;

    render(<HostChannelDistribution />);

    expect(await screen.findByText("Booking.com")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+ Add channel" })).not.toBeInTheDocument();
  });

  test("with the flag on, a sentence under the title says what the page is for", async () => {
    hostApi.MOCK_HOST_DISTRIBUTION_ENABLED = true;

    render(<HostChannelDistribution />);

    expect(await screen.findByText("Show your listings on domits.com, your own website and other booking platforms.")).toBeInTheDocument();
  });

  test("with the flag off, the old view gets no new sentence", async () => {
    getChannexStatus.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));

    render(<HostChannelDistribution />);

    expect(await screen.findByText("No channel connected yet")).toBeInTheDocument();
    expect(screen.queryByText("Show your listings on domits.com, your own website and other booking platforms.")).not.toBeInTheDocument();
  });

  test("with the flag off, the + Add channel button stays", async () => {
    getChannexStatus.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));

    render(<HostChannelDistribution />);

    expect(await screen.findByText("No channel connected yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ Add channel" })).toBeInTheDocument();
  });
});
