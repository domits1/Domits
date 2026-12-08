/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HostReservations from "./HostReservations";
import getReservationsFromToken from "./services/getReservationsFromToken.js";

jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token" }));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("react-toastify", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const buildReservationsResponse = (statuses) => ({
  response: [
    {
      id: "property-1",
      title: "Test Apartment",
      city: "Amsterdam",
      country: "Netherlands",
      rate: 100,
      photos: [],
      res: {
        response: statuses.map((status, index) => ({
          id: `booking-${index}`,
          status,
          guestname: `Guest ${index}`,
          arrivaldate: "2026-12-10",
          departuredate: "2026-12-12",
        })),
      },
    },
  ],
});

describe("HostReservations status badge", () => {
  // The backend writes both spellings, so both must render the same badge.
  test("shows Cancelled for cancelled bookings in either spelling", async () => {
    getReservationsFromToken.mockResolvedValue(buildReservationsResponse(["Cancelled", "Canceled"]));

    render(
      <MemoryRouter>
        <HostReservations />
      </MemoryRouter>
    );

    await screen.findByText("Guest 1");
    expect(screen.getAllByText("Cancelled")).toHaveLength(2);
  });
});

const renderReservations = () =>
  render(
    <MemoryRouter>
      <HostReservations />
    </MemoryRouter>
  );

const propertyWith = (bookings) => ({
  response: [
    {
      id: "property-1",
      title: "Test Apartment",
      city: "Amsterdam",
      country: "Netherlands",
      rate: 100,
      photos: [],
      res: { response: bookings },
    },
  ],
});

const websiteBooking = (overrides) => ({
  arrivaldate: "2026-12-10",
  departuredate: "2026-12-12",
  booking_source: "STANDALONE_SITE",
  total_price: 2450,
  ...overrides,
});

describe("HostReservations commission", () => {
  test("shows the stored commission and total of a website booking, and Set on accept before it is accepted", async () => {
    getReservationsFromToken.mockResolvedValue(
      propertyWith([
        websiteBooking({
          id: "site-paid",
          status: "Awaiting Payment",
          guestname: "Site Guest",
          commission_amount_cents: "11025",
        }),
        websiteBooking({
          id: "site-request",
          status: "Inquiry",
          guestname: "Request Guest",
          commission_amount_cents: null,
        }),
        {
          id: "marketplace",
          status: "Paid",
          guestname: "Marketplace Guest",
          arrivaldate: "2026-12-10",
          departuredate: "2026-12-12",
        },
      ])
    );

    renderReservations();

    const siteRow = (await screen.findByText("Site Guest")).closest("tr");
    expect(within(siteRow).getByText("€110.25")).toBeInTheDocument();
    expect(within(siteRow).getByText("€2450")).toBeInTheDocument();
    const requestRow = screen.getByText("Request Guest").closest("tr");
    expect(within(requestRow).getByText("Set on accept")).toBeInTheDocument();
    expect(within(requestRow).queryByText("€245.00")).toBeNull();
    const marketplaceRow = screen.getByText("Marketplace Guest").closest("tr");
    expect(within(marketplaceRow).getByText("€20.00")).toBeInTheDocument();
    expect(within(marketplaceRow).getByText("€200")).toBeInTheDocument();
  });
});
