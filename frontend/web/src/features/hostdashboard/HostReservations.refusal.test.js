/**
 * @jest-environment jsdom
 */

import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import HostReservations from "./HostReservations";
import getReservationsFromToken from "./services/getReservationsFromToken.js";

jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token" }));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: async () => ({}) }));
jest.mock("react-toastify", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));

const GENERIC = "Failed to update request status.";

const renderWithRequest = async () => {
  getReservationsFromToken.mockResolvedValue({
    response: [
      {
        id: "property-1",
        title: "Test Apartment",
        city: "Amsterdam",
        country: "Netherlands",
        rate: 100,
        photos: [],
        res: {
          response: [
            {
              id: "site-request",
              status: "Inquiry",
              guestname: "Request Guest",
              arrivaldate: "2026-12-10",
              departuredate: "2026-12-12",
              booking_source: "STANDALONE_SITE",
              total_price: 2450,
            },
          ],
        },
      },
    ],
  });
  render(
    <MemoryRouter>
      <HostReservations />
    </MemoryRouter>
  );
  await screen.findByText("Request Guest");
};

const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });

const accept = () => {
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, accept" }));
};

const decline = () => {
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
};

const expectRequestUnchanged = () => {
  const row = screen.getByText("Request Guest").closest("tr");
  expect(within(row).getByText("Request")).toBeInTheDocument();
  expect(within(row).getByRole("button", { name: "Accept" })).toBeEnabled();
};

describe("HostReservations refusals through the real request", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = jest.fn();
  });

  afterEach(() => {
    delete global.fetch;
  });

  test.each([
    ["accept", accept, answer(400, "Booking is not in Inquiry status."), "Booking is not in Inquiry status."],
    [
      "accept",
      accept,
      answer(409, {
        message:
          "Connect your Stripe account under Finance and finish the payout setup before you accept. The guest pays you directly.",
        code: "HOST_PAYOUTS_NOT_READY",
      }),
      "Connect your Stripe account under Finance and finish the payout setup before you accept. The guest pays you directly.",
    ],
    ["decline", decline, answer(409, "Booking is not in Inquiry status."), "Booking is not in Inquiry status."],
    ["accept", accept, answer(500, "Internal details"), GENERIC],
  ])("shows the right message when %s is refused (%#)", async (_, act, response, message) => {
    global.fetch.mockResolvedValue(response);
    await renderWithRequest();

    act();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expectRequestUnchanged();
  });

  test("shows the general message when the network fails", async () => {
    global.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await renderWithRequest();

    accept();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(GENERIC));
    expectRequestUnchanged();
  });
});
