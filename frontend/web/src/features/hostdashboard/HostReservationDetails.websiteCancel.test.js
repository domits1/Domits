/**
 * @jest-environment jsdom
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "react-toastify";
import HostReservationDetails from "./HostReservationDetails";
import getReservationsFromToken from "./services/getReservationsFromToken.js";
import { updateInquiryStatus } from "./services/reservationService.js";

jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token", getCognitoUserId: () => null }));
jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("./services/reservationService.js", () => ({ updateInquiryStatus: jest.fn() }));
jest.mock("react-toastify", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));

const PAID_WEBSITE_BOOKING = {
  id: "site-booking",
  status: "Paid",
  property_id: "property-1",
  arrivaldate: "2027-05-10",
  departuredate: "2027-05-12",
  booking_source: "STANDALONE_SITE",
  total_price: 2450,
  paymentid: "pi_1",
  guestid: "dbw-guest",
  guestname: "Site Guest",
  createdat: Date.UTC(2026, 9, 13, 12),
};

const renderDetailsFor = async (booking) => {
  getReservationsFromToken.mockResolvedValue([
    { id: "property-1", title: "Test Apartment", city: "Amsterdam", res: { response: [booking] } },
  ]);
  global.fetch = jest.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }));
  render(
    <MemoryRouter initialEntries={[`/reservations/${booking.id}`]}>
      <Routes>
        <Route path="/reservations/:id" element={<HostReservationDetails />} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByText("No house rules specified");
};

const cancelFromThePage = async (result) => {
  updateInquiryStatus.mockResolvedValue(result);
  fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull());
};

beforeEach(() => jest.clearAllMocks());

describe("cancelling a website booking from the host's reservation page", () => {
  test("cancels a paid booking with a full refund and then shows it as cancelled and refunded", async () => {
    await renderDetailsFor(PAID_WEBSITE_BOOKING);

    await cancelFromThePage({ status: "Cancelled", refund: { status: "refunded", amountCents: 245000 } });

    expect(updateInquiryStatus).toHaveBeenCalledWith("site-booking", "cancel-website-booking", "token");
    expect(toast.success).toHaveBeenCalledWith("Booking cancelled. The guest gets a full refund of €2,450.00.");
    expect(screen.getAllByText("Refunded").length).toBeGreaterThan(0);
  });

  test("warns the host when the refund did not go through", async () => {
    await renderDetailsFor(PAID_WEBSITE_BOOKING);

    await cancelFromThePage({ status: "Cancelled", refund: { status: "unknown", amountCents: 245000 } });

    expect(toast.warning).toHaveBeenCalledWith(
      "Booking cancelled, but the refund did not go through. Domits support will refund the guest."
    );
  });

  test("shows no refund status after cancelling a booking that was never paid", async () => {
    await renderDetailsFor({ ...PAID_WEBSITE_BOOKING, status: "Awaiting Payment", paymentid: "cs_test_1" });

    await cancelFromThePage({ status: "Cancelled", refund: null });

    expect(toast.success).toHaveBeenCalledWith("Booking cancelled. The payment link no longer works.");
    expect(screen.queryByText("Refund status")).toBeNull();
  });

  test.each([
    ["a paid marketplace booking", { booking_source: null }],
    ["a website request", { status: "Inquiry" }],
  ])("offers no cancel button for %s", async (_case, change) => {
    await renderDetailsFor({ ...PAID_WEBSITE_BOOKING, ...change });

    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
  });
});
