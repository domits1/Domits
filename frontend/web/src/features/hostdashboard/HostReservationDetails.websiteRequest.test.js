/**
 * @jest-environment jsdom
 */

import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import HostReservationDetails from "./HostReservationDetails";
import getReservationsFromToken from "./services/getReservationsFromToken.js";

jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token", getCognitoUserId: () => null }));
jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("react-toastify", () => ({ toast: { error: () => {}, success: () => {} } }));

const WEBSITE_REQUEST = {
  id: "site-request",
  status: "Inquiry",
  property_id: "property-1",
  arrivaldate: "2026-12-10",
  departuredate: "2026-12-12",
  bookingtype: "inquiry",
  booking_source: "STANDALONE_SITE",
  total_price: 2450,
  guestid: "dbw-guest",
  guestname: "Site Guest",
  guest_email: "guest@example.test",
};
const MARKETPLACE_REQUEST = { ...WEBSITE_REQUEST, id: "marketplace-request", booking_source: null, total_price: null };
const LISTING = {
  property: { title: "Test Apartment" },
  location: { city: "Amsterdam", country: "Netherlands" },
  images: [],
  rules: [],
};

const renderDetailsFor = async (booking, listing = LISTING) => {
  getReservationsFromToken.mockResolvedValue([
    {
      id: "property-1",
      title: "Test Apartment",
      city: "Amsterdam",
      country: "Netherlands",
      rate: 100,
      res: { response: [booking] },
    },
  ]);
  global.fetch = jest.fn(async (url) =>
    String(url).includes("hostDashboard/single")
      ? { ok: true, status: 200, json: async () => listing }
      : { ok: false, status: 404, json: async () => ({}) }
  );
  render(
    <MemoryRouter initialEntries={[`/reservations/${booking.id}`]}>
      <Routes>
        <Route path="/reservations/:id" element={<HostReservationDetails />} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByText("No house rules specified");
};

describe("the reservation details of a request from the host's website", () => {
  test("says the request came from the host's website", async () => {
    await renderDetailsFor(WEBSITE_REQUEST);

    expect(screen.getByText("Booked via Your website")).toBeInTheDocument();
    expect(screen.queryByText("Booked via Inquiry")).toBeNull();
  });

  test("keeps the channel of a marketplace request", async () => {
    await renderDetailsFor(MARKETPLACE_REQUEST);

    expect(screen.getByText("Booked via Inquiry")).toBeInTheDocument();
  });
});

describe("the check-in and check-out times on the reservation details", () => {
  const withTimes = (checkIn, checkOut) => ({ ...LISTING, checkIn: { checkIn, checkOut } });

  test("shows the check-in window and the check-out time without seconds", async () => {
    await renderDetailsFor(
      WEBSITE_REQUEST,
      withTimes({ from: "15:00:00", till: "22:00:00" }, { from: "11:00:00", till: "12:00:00" })
    );

    expect(screen.getByText("Check-in: 15:00 - 22:00")).toBeInTheDocument();
    expect(screen.getByText("Check-out: by 11:00")).toBeInTheDocument();
    expect(screen.queryByText(/:00:00/)).toBeNull();
  });

  test("shows one check-in time when the window has no end, and no check-out line without a time", async () => {
    await renderDetailsFor(
      WEBSITE_REQUEST,
      withTimes({ from: "15:00:00", till: "15:00:00" }, { from: null, till: null })
    );

    expect(screen.getAllByText("Check-in: 15:00")).toHaveLength(2);
    expect(screen.queryByText(/Check-out/)).toBeNull();
  });
});
