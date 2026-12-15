/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { LanguageContext } from "../../context/LanguageContext";
import HostReservationDetails from "./HostReservationDetails";
import { getAccessToken } from "../../services/getAccessToken.js";
import getReservationsFromToken from "./services/getReservationsFromToken.js";

jest.mock("../../services/getAccessToken.js", () => ({
  getAccessToken: jest.fn(() => null),
  getCognitoUserId: () => null,
}));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("./services/getReservationsFromToken.js", () => jest.fn(async () => []));
jest.mock("react-toastify", () => ({ toast: { error: () => {}, success: () => {} } }));

const bookingWith = (guestScreening) => ({
  id: "booking-1",
  status: "Paid",
  property_id: "property-1",
  title: "Test Apartment",
  city: "Amsterdam",
  country: "Netherlands",
  arrivaldate: "2026-12-10",
  departuredate: "2026-12-12",
  guestScreening,
});

const renderPage = (booking) =>
  render(
    <LanguageContext.Provider value={{ language: "en" }}>
      <MemoryRouter initialEntries={[{ pathname: "/reservations/booking-1", state: { booking } }]}>
        <Routes>
          <Route path="/reservations/:id" element={<HostReservationDetails />} />
        </Routes>
      </MemoryRouter>
    </LanguageContext.Provider>
  );

const renderDetailsWith = async (guestScreening) => {
  renderPage(bookingWith(guestScreening));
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

  test("a reload shows the result of now, not the one from when the list was opened", async () => {
    getAccessToken.mockReturnValue("token");
    getReservationsFromToken.mockResolvedValue([
      {
        id: "property-1",
        title: "Test Apartment",
        city: "Amsterdam",
        country: "Netherlands",
        res: { response: [bookingWith({ status: "FAILED", reason: "Invalid Email" })] },
      },
    ]);

    await renderDetailsWith({ status: "PENDING", reason: null });

    expect(getReservationsFromToken).toHaveBeenCalledWith("token");
    expect(within(card()).getByText("Screening failed")).toBeInTheDocument();
    expect(within(card()).queryByText(/do not have to do anything/i)).toBeNull();
  });

  test("a failed request while the host is logged in shows the error, not the booking from the list", async () => {
    getAccessToken.mockReturnValue("token");
    getReservationsFromToken.mockRejectedValue(new Error("Failed to fetch reservations"));

    renderPage(bookingWith({ status: "PENDING", reason: null }));

    expect(await screen.findByText("Failed to load reservation details.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Guest screening" })).toBeNull();
    expect(screen.queryByText("Test Apartment")).toBeNull();
  });
});

describe("the reservation details while the booking loads", () => {
  test("the payment card shows a loader instead of a total of 0.00", async () => {
    getAccessToken.mockReturnValue("token");
    getReservationsFromToken.mockReturnValue(new Promise(() => {}));

    renderPage(bookingWith({ status: "PENDING", reason: null }));

    expect(await screen.findByText("Loading amount...")).toBeInTheDocument();
    expect(screen.queryByText(/0\.00/)).toBeNull();
  });

  test("the property card shows no night or guest count of 0", async () => {
    getAccessToken.mockReturnValue("token");
    getReservationsFromToken.mockReturnValue(new Promise(() => {}));

    renderPage(bookingWith({ status: "PENDING", reason: null }));

    expect(await screen.findByText("Loading amount...")).toBeInTheDocument();
    expect(screen.queryByText(/^0 (nights|guests)$/)).toBeNull();
  });
});
