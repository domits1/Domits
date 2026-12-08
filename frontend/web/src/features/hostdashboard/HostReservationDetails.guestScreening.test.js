/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { LanguageContext } from "../../context/LanguageContext";
import HostReservationDetails from "./HostReservationDetails";

jest.mock("../../services/getAccessToken.js", () => ({
  getAccessToken: () => null,
  getCognitoUserId: () => null,
}));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("./services/getReservationsFromToken.js", () => async () => ({}));
jest.mock("react-toastify", () => ({ toast: { error: () => {}, success: () => {} } }));

const renderDetailsWith = async (guestScreening) => {
  const booking = {
    id: "booking-1",
    status: "Paid",
    property_id: "property-1",
    title: "Test Apartment",
    city: "Amsterdam",
    country: "Netherlands",
    arrivaldate: "2026-12-10",
    departuredate: "2026-12-12",
    guestScreening,
  };
  render(
    <LanguageContext.Provider value={{ language: "en" }}>
      <MemoryRouter initialEntries={[{ pathname: "/reservations/booking-1", state: { booking } }]}>
        <Routes>
          <Route path="/reservations/:id" element={<HostReservationDetails />} />
        </Routes>
      </MemoryRouter>
    </LanguageContext.Provider>
  );
  await screen.findAllByText("Test Apartment");
};

const card = () => screen.getByRole("region", { name: "Guest screening" });

describe("the guest screening on the reservation details", () => {
  test.each([
    ["FLAGGED", "Screening flagged"],
    ["FAILED", "Screening failed"],
  ])("a %s guest comes with the reason and what the host can do", async (status, label) => {
    await renderDetailsWith({ status, reason: "Invalid Email" });

    expect(within(card()).getByText(label)).toBeInTheDocument();
    expect(within(card()).getByText("Invalid Email")).toBeInTheDocument();
    expect(within(card()).getByText(/message the guest/i)).toBeInTheDocument();
    expect(within(card()).getByText(/not cancelled automatically/i)).toBeInTheDocument();
  });

  test("a flagged guest without a reason has no empty reason line", async () => {
    await renderDetailsWith({ status: "FLAGGED", reason: null });

    expect(within(card()).queryByText(/reason/i)).toBeNull();
  });

  test("a technical problem says nothing about the guest", async () => {
    await renderDetailsWith({ status: "UNAVAILABLE", reason: null });

    expect(within(card()).getByText("Screening unavailable")).toBeInTheDocument();
    expect(within(card()).getByText(/technical problem/i)).toBeInTheDocument();
    expect(within(card()).queryByText(/message the guest/i)).toBeNull();
  });

  test.each([[undefined], [null], [{ status: "SOMETHING_NEW", reason: null }]])("there is no card for %p", async (guestScreening) => {
    await renderDetailsWith(guestScreening);

    expect(screen.queryByText("Guest screening")).toBeNull();
  });
});
