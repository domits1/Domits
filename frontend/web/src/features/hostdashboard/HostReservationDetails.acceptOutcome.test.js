/**
 * @jest-environment jsdom
 */

import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "react-toastify";
import HostReservationDetails from "./HostReservationDetails";
import getReservationsFromToken from "./services/getReservationsFromToken.js";

jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token", getCognitoUserId: () => null }));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("./services/getReservationsFromToken.js", () => jest.fn(async () => []));
jest.mock("react-toastify", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));

const REQUEST = {
  id: "site-request",
  status: "Inquiry",
  property_id: "property-1",
  title: "Test Apartment",
  city: "Amsterdam",
  country: "Netherlands",
  arrivaldate: "2026-12-10",
  departuredate: "2026-12-12",
  booking_source: "STANDALONE_SITE",
  total_price: 2450,
};
const PAYMENT_URL = "https://checkout.stripe.test/c/pay/cs_test_1";

const acceptAnswering = async (status, body) => {
  getReservationsFromToken.mockResolvedValue([
    {
      id: REQUEST.property_id,
      title: REQUEST.title,
      city: REQUEST.city,
      country: REQUEST.country,
      res: { response: [REQUEST] },
    },
  ]);
  global.fetch = jest.fn(async (url, options) => {
    if (options?.method === "PATCH") return { ok: status < 400, status, json: async () => body };
    return { ok: false, status: 404, json: async () => ({}) };
  });
  render(
    <MemoryRouter initialEntries={[{ pathname: `/reservations/${REQUEST.id}`, state: { booking: REQUEST } }]}>
      <Routes>
        <Route path="/reservations/:id" element={<HostReservationDetails />} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
  await screen.findByText("Accept this request?");
  fireEvent.click(screen.getAllByRole("button", { name: "Accept" }).at(-1));
};

describe("accepting a website request on the reservation page", () => {
  afterEach(() => jest.clearAllMocks());

  test("keeps the payment link on screen when it could not be emailed", async () => {
    await acceptAnswering(200, {
      status: "Awaiting Payment",
      declinedCount: 0,
      paymentLink: { url: PAYMENT_URL, emailed: false },
    });

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        expect.stringContaining(`Send this link to the guest: ${PAYMENT_URL}`),
        expect.objectContaining({ autoClose: false })
      )
    );
  });

  test("shows the server's reason when the accept is refused", async () => {
    const reason = "Connect your Stripe account under Finance and finish the payout setup before you accept.";
    await acceptAnswering(409, reason);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(reason));
  });
});
