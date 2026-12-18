/**
 * @jest-environment jsdom
 */

import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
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
  total_price_minor: 245000,
  paymentid: "pi_1",
  guestid: "dbw-guest",
  guestname: "Site Guest",
  createdat: Date.UTC(2026, 9, 13, 12),
};
const OTHER_BOOKING = { ...PAID_WEBSITE_BOOKING, id: "other-booking", guestname: "Other Guest" };

const renderDetailsFor = async (booking) => {
  getReservationsFromToken.mockResolvedValue([
    {
      id: "property-1",
      title: "Test Apartment",
      city: "Amsterdam",
      res: { response: [booking, OTHER_BOOKING] },
    },
  ]);
  global.fetch = jest.fn(async () => ({ ok: false, status: 404, json: async () => ({}) }));
  render(
    <MemoryRouter initialEntries={[`/reservations/${booking.id}`]}>
      <Routes>
        <Route
          path="/reservations/:id"
          element={
            <>
              <HostReservationDetails />
              <Link to="/reservations/other-booking">Open the other booking</Link>
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByText("No house rules specified");
};

const cancelFromThePage = async (result) => {
  updateInquiryStatus.mockResolvedValue({ bookingId: "site-booking", status: "Cancelled", ...result });
  fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
  fireEvent.click(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1));
  return screen.findByRole("status");
};

const today = () => new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short" });

beforeEach(() => jest.clearAllMocks());

describe("cancelling a website booking from the host's reservation page", () => {
  test("shows the booking as cancelled and refunded right away, with the refunded amount", async () => {
    await renderDetailsFor(PAID_WEBSITE_BOOKING);

    const outcome = await cancelFromThePage({ refund: { status: "refunded", amountCents: 245000 } });

    expect(updateInquiryStatus).toHaveBeenCalledWith("site-booking", "cancel-website-booking", "token");
    expect(screen.getByText("Booking cancelled")).toBeInTheDocument();
    expect(outcome).toHaveTextContent("The guest gets a full refund of €2,450.00.");
    expect(screen.getAllByText("Refunded").length).toBeGreaterThan(0);
    expect(screen.getAllByText(today()).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
  });

  test("tells the host that support arranges a refund Stripe did not confirm", async () => {
    await renderDetailsFor(PAID_WEBSITE_BOOKING);

    const outcome = await cancelFromThePage({ refund: { status: "unknown", amountCents: 245000 } });

    expect(outcome).toHaveTextContent(
      "The refund of €2,450.00 is not confirmed yet, so Domits support arranges it with the guest."
    );
    expect(screen.getAllByText("Unknown").length).toBeGreaterThan(0);
  });

  test("tells the host that nothing was charged for a booking that was never paid", async () => {
    await renderDetailsFor({ ...PAID_WEBSITE_BOOKING, status: "Awaiting Payment", paymentid: "cs_test_1" });

    const outcome = await cancelFromThePage({ refund: null });

    expect(outcome).toHaveTextContent("Nothing was charged, and the guest's payment link no longer works.");
    expect(screen.queryByText("Refund status")).toBeNull();
  });

  test("does not carry the outcome over to the next booking the host opens", async () => {
    await renderDetailsFor(PAID_WEBSITE_BOOKING);
    await cancelFromThePage({ refund: { status: "refunded", amountCents: 245000 } });

    fireEvent.click(screen.getByRole("link", { name: "Open the other booking" }));

    await screen.findAllByText("Other Guest");
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeInTheDocument();
  });

  test("names the amount the backend will refund in the confirm step", async () => {
    await renderDetailsFor({ ...PAID_WEBSITE_BOOKING, total_price: 2450, total_price_minor: "240000" });

    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));

    expect(screen.getByText("The guest gets a full refund of €2,400.00. This cannot be undone.")).toBeInTheDocument();
  });

  test("does not mark the next booking as cancelled when the host leaves before the answer arrives", async () => {
    let answer;
    updateInquiryStatus.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    await renderDetailsFor(PAID_WEBSITE_BOOKING);
    fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1));

    fireEvent.click(screen.getByRole("link", { name: "Open the other booking" }));
    await screen.findAllByText("Other Guest");
    await act(async () => {
      answer({ bookingId: "site-booking", status: "Cancelled", refund: { status: "refunded", amountCents: 245000 } });
    });

    expect(screen.queryByText("Refunded")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel booking" })).toBeInTheDocument();
  });

  test.each([
    ["a paid marketplace booking", { booking_source: null }],
    ["a website request", { status: "Inquiry" }],
    ["an already cancelled booking", { status: "Cancelled" }],
    ["a stay the host checked out", { checked_out_at: Date.UTC(2027, 4, 12, 10) }],
    ["a website booking whose payment failed", { status: "Failed" }],
  ])("offers no cancel button for %s", async (_case, change) => {
    await renderDetailsFor({ ...PAID_WEBSITE_BOOKING, ...change });

    expect(screen.queryByRole("button", { name: "Cancel booking" })).toBeNull();
  });
});
