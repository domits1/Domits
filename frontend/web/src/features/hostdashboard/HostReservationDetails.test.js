/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import HostReservationDetails from "./HostReservationDetails";

// Plain functions, not jest.fn(): the Jest config resets mock implementations before each test.
jest.mock("../../services/getAccessToken.js", () => ({
  getAccessToken: () => null,
  getCognitoUserId: () => null,
}));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("./services/getReservationsFromToken.js", () => async () => ({}));
jest.mock("react-toastify", () => ({ toast: { error: () => {}, success: () => {} } }));

const bookingFields = {
  property_id: "property-1",
  title: "Test Apartment",
  city: "Amsterdam",
  country: "Netherlands",
  arrivaldate: "2026-12-10",
  departuredate: "2026-12-12",
};

const renderDetailsFor = (booking) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: `/reservations/${booking.id}`, state: { booking } }]}>
      <Routes>
        <Route path="/reservations/:id" element={<HostReservationDetails />} />
      </Routes>
    </MemoryRouter>
  );

describe("HostReservationDetails status", () => {
  test("shows Cancelled instead of the unknown-status fallback for a cancelled booking", async () => {
    renderDetailsFor({
      id: "booking-1",
      status: "Canceled",
      ...bookingFields,
    });

    await screen.findAllByText("Test Apartment");
    expect(screen.getAllByText("Cancelled").length).toBeGreaterThan(0);
    expect(screen.queryByText("Payment status unavailable")).toBeNull();
  });

  test("shows Expired and the missed payment for a booking that was not paid in time", async () => {
    renderDetailsFor({
      id: "booking-3",
      status: "Expired",
      ...bookingFields,
    });

    await screen.findAllByText("Test Apartment");
    expect(screen.getAllByText("Expired").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Payment not received in time").length).toBeGreaterThan(0);
    expect(screen.queryByText("Payment status unavailable")).toBeNull();
  });

  test("does not show the booking date as the payment date of an expired booking", async () => {
    renderDetailsFor({ ...bookingFields, id: "booking-4", status: "Expired", createdat: "2026-11-01" });

    await screen.findAllByText("Test Apartment");
    expect(screen.getByText(/Booked on 01 Nov/)).toBeInTheDocument();
    expect(screen.queryByText(/^01 Nov/)).toBeNull();
  });

  test("names the reservation Reserved while the payment itself still reads Awaiting payment", async () => {
    renderDetailsFor({
      id: "booking-2",
      status: "Awaiting Payment",
      ...bookingFields,
    });

    await screen.findAllByText("Test Apartment");
    expect(screen.getAllByText("Reserved").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Awaiting payment").length).toBeGreaterThan(0);
  });

  test("shows Closed and no check-out action for a paid stay the host checked out", async () => {
    renderDetailsFor({
      id: "booking-3",
      status: "Paid",
      checked_out_at: 1792281600000,
      property_id: "property-1",
      title: "Test Apartment",
      city: "Amsterdam",
      country: "Netherlands",
      arrivaldate: "2026-12-10",
      departuredate: "2026-12-12",
    });

    await screen.findAllByText("Test Apartment");
    expect(screen.getAllByText("Closed").length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /check out/i })).toBeNull();
  });

  test.each([
    ["offers check out from the arrival date", "2026-01-10", true],
    ["does not offer check out before the arrival date", "2099-01-10", false],
  ])("%s", async (_name, arrivaldate, offered) => {
    renderDetailsFor({
      id: "booking-4",
      status: "Paid",
      property_id: "property-1",
      title: "Test Apartment",
      city: "Amsterdam",
      country: "Netherlands",
      arrivaldate,
      departuredate: "2099-01-12",
    });

    await screen.findAllByText("Test Apartment");
    expect(Boolean(screen.queryByRole("button", { name: "Check out guest" }))).toBe(offered);
  });
});