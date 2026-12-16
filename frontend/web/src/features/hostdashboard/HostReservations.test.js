/**
 * @jest-environment jsdom
 */

import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "react-toastify";
import { MemoryRouter } from "react-router-dom";
import HostReservations from "./HostReservations";
import getReservationsFromToken from "./services/getReservationsFromToken.js";
import { updateInquiryStatus } from "./services/reservationService.js";
import { fetchPropertySummaries } from "../guestdashboard/services/propertySummaryService";

jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token" }));
jest.mock("../guestdashboard/services/propertySummaryService", () => ({ fetchPropertySummaries: jest.fn() }));
jest.mock("react-toastify", () => ({ toast: { error: jest.fn(), success: jest.fn(), warning: jest.fn() } }));
jest.mock("./services/reservationService.js", () => ({ updateInquiryStatus: jest.fn() }));

beforeEach(() => fetchPropertySummaries.mockResolvedValue({}));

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
          ...(typeof status === "string" ? { status } : status),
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

  test("shows Expired for a booking that was not paid in time", async () => {
    getReservationsFromToken.mockResolvedValue(buildReservationsResponse(["Expired"]));

    render(
      <MemoryRouter>
        <HostReservations />
      </MemoryRouter>
    );

    await screen.findByText("Guest 0");
    expect(screen.getByText("Expired")).toBeInTheDocument();
  });

  test("names a booking that is waiting for payment Reserved, in the badge and the tab", async () => {
    getReservationsFromToken.mockResolvedValue(buildReservationsResponse(["Awaiting Payment"]));

    render(
      <MemoryRouter>
        <HostReservations />
      </MemoryRouter>
    );

    await screen.findByText("Guest 0");
    expect(screen.getByText("Reserved")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reserved (1)" })).toBeInTheDocument();
    expect(screen.queryByText(/awaiting payment/i)).toBeNull();
  });

  test("shows Closed for a paid stay the host checked out, and Paid for one that is not checked out", async () => {
    getReservationsFromToken.mockResolvedValue(
      buildReservationsResponse([{ status: "Paid", checked_out_at: 1792281600000 }, { status: "Paid" }])
    );

    render(
      <MemoryRouter>
        <HostReservations />
      </MemoryRouter>
    );

    await screen.findByText("Guest 1");
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("Paid")).toBeInTheDocument();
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

const renderWebsiteBookingRow = async (overrides) => {
  getReservationsFromToken.mockResolvedValue(propertyWith([websiteBooking(overrides)]));
  renderReservations();
  return (await screen.findByText(overrides.guestname)).closest("tr");
};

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
    expect(within(siteRow).getByText("€2,450.00")).toBeInTheDocument();
    const requestRow = screen.getByText("Request Guest").closest("tr");
    expect(within(requestRow).getByText("Set on accept")).toBeInTheDocument();
    expect(within(requestRow).queryByText("€245.00")).toBeNull();
    const marketplaceRow = screen.getByText("Marketplace Guest").closest("tr");
    expect(within(marketplaceRow).getByText("€20.00")).toBeInTheDocument();
    expect(within(marketplaceRow).getByText("€200.00")).toBeInTheDocument();
  });

  test("shows no commission for a website booking whose payment link expired, as nothing was charged", async () => {
    const row = await renderWebsiteBookingRow({
      id: "site-failed",
      status: "Failed",
      guestname: "Expired Guest",
      commission_amount_cents: "11025",
    });
    expect(within(row).getByText("–")).toBeInTheDocument();
    expect(within(row).queryByText("€110.25")).toBeNull();
  });
});

describe("HostReservations search", () => {
  test.each(["dbw-abcdefghjk", " DBW-ABCDEFGHJK ", "site-ref-id", "SITE-REF-ID", "site guest"])(
    "finds a website booking by %p",
    async (query) => {
      getReservationsFromToken.mockResolvedValue(
        propertyWith([
          websiteBooking({
            id: "SITE-REF-ID",
            status: "Inquiry",
            guestname: "Site Guest",
            public_booking_ref: "DBW-ABCDEFGHJK",
          }),
          websiteBooking({ id: "other-booking", status: "Inquiry", guestname: "Other Guest" }),
        ])
      );
      renderReservations();
      await screen.findByText("Site Guest");

      fireEvent.change(screen.getByPlaceholderText(/^Search guest/), { target: { value: query } });

      expect(screen.getByText("Site Guest")).toBeInTheDocument();
      expect(screen.queryByText("Other Guest")).toBeNull();
    }
  );

  test("shows the match of a search started from the second page", async () => {
    const references = "ABCDEFGHJKL";
    getReservationsFromToken.mockResolvedValue(
      propertyWith(
        [...references].map((letter, index) =>
          websiteBooking({ id: `booking-${index}`, guestname: `Guest ${letter}`, public_booking_ref: `DBW-${letter}` })
        )
      )
    );
    renderReservations();
    await screen.findByText("Guest A");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Guest L");

    fireEvent.change(screen.getByPlaceholderText(/^Search guest/), { target: { value: "DBW-A" } });

    expect(screen.getByText("Guest A")).toBeInTheDocument();
  });
});

describe("HostReservations public listing summaries", () => {
  test("are not asked for a website booking", async () => {
    await renderWebsiteBookingRow({ id: "site", status: "Inquiry", guestname: "Site Guest" });

    expect(fetchPropertySummaries).not.toHaveBeenCalled();
  });

  test("are still asked for a marketplace booking without an image", async () => {
    const marketplaceBooking = { ...websiteBooking({}), booking_source: null, guestname: "A" };
    getReservationsFromToken.mockResolvedValue(propertyWith([marketplaceBooking]));
    renderReservations();

    await waitFor(() => expect(fetchPropertySummaries).toHaveBeenCalledWith(["property-1"]));
  });
});

const PAYMENT_URL = "https://checkout.stripe.com/c/pay/cs_test_link";

const acceptTheRequest = async () => {
  getReservationsFromToken.mockResolvedValue(
    propertyWith([websiteBooking({ id: "site-request", status: "Inquiry", guestname: "Request Guest" })])
  );
  renderReservations();
  await screen.findByText("Request Guest");
  fireEvent.click(screen.getByRole("button", { name: "Accept" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, accept" }));
};

describe("HostReservations commission of a website booking accepted before the commission was stored", () => {
  test("keeps today's commission display instead of Set on accept", async () => {
    const row = await renderWebsiteBookingRow({
      id: "old-flow",
      status: "Awaiting Payment",
      guestname: "Old Flow Guest",
    });
    expect(within(row).getByText("€20.00")).toBeInTheDocument();
    expect(within(row).queryByText("Set on accept")).toBeNull();
  });
});

describe("HostReservations commission of a declined website request", () => {
  test("shows no commission for a request that was declined", async () => {
    const row = await renderWebsiteBookingRow({ id: "declined", status: "Declined", guestname: "Declined Guest" });
    expect(within(row).getByText("–")).toBeInTheDocument();
    expect(within(row).queryByText("€20.00")).toBeNull();
  });
});

describe("HostReservations accepting a website booking", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test.each([
    ["a response without a payment link, as for a marketplace booking", { declinedCount: 0 }, "Request accepted."],
    [
      "emailed, nothing declined",
      { declinedCount: 0, paymentLink: { url: PAYMENT_URL, emailed: true } },
      "Request accepted. The payment link was emailed to the guest.",
    ],
    [
      "emailed, one overlapping request declined",
      { declinedCount: 1, paymentLink: { url: PAYMENT_URL, emailed: true } },
      "Request accepted. 1 other overlapping request was automatically declined. The payment link was emailed to the guest.",
    ],
  ])("tells the host what happened after accepting (%s)", async (_, response, message) => {
    updateInquiryStatus.mockResolvedValue({ bookingId: "site-request", status: "Awaiting Payment", ...response });

    await acceptTheRequest();

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith(message));
    expect(toast.warning).not.toHaveBeenCalled();
  });

  test("keeps a warning open with a selectable link and a close button when the payment link could not be emailed", async () => {
    updateInquiryStatus.mockResolvedValue({
      bookingId: "site-request",
      status: "Awaiting Payment",
      declinedCount: 0,
      paymentLink: { url: PAYMENT_URL, emailed: false },
    });

    await acceptTheRequest();

    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith(
        `Request accepted, but the payment link could not be emailed. Send this link to the guest: ${PAYMENT_URL}`,
        expect.objectContaining({ autoClose: false, closeOnClick: false, draggable: false })
      )
    );
    expect(toast.success).not.toHaveBeenCalled();

    const { closeButton } = toast.warning.mock.calls[0][1];
    const closeToast = jest.fn();
    render(closeButton({ closeToast }));
    const close = screen.getByRole("button", { name: "Close" });
    expect(close).not.toHaveClass("Toastify__close-button");
    fireEvent.click(close);
    expect(closeToast).toHaveBeenCalledTimes(1);
  });
});

const refusal = (status, response) =>
  Object.assign(new Error(response?.message || `Failed to update inquiry status: ${status}`), { status, response });

describe("HostReservations when accepting is refused", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test.each([
    [
      "a 409 with the server's message",
      refusal(409, {
        message:
          "Connect your Stripe account under Finance and finish the payout setup before you accept. The guest pays you directly.",
        code: "HOST_PAYOUTS_NOT_READY",
      }),
      "Connect your Stripe account under Finance and finish the payout setup before you accept. The guest pays you directly.",
    ],
    [
      "a 400 with the server's message",
      refusal(400, { message: "Dates are no longer available for this booking." }),
      "Dates are no longer available for this booking.",
    ],
    ["a 500", refusal(500, { message: "Internal details" }), "Failed to update request status."],
    ["a 404 without a server message", refusal(404, null), "Failed to update request status."],
  ])("shows the right message and keeps the request (%s)", async (_, error, message) => {
    updateInquiryStatus.mockRejectedValue(error);

    await acceptTheRequest();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    const row = screen.getByText("Request Guest").closest("tr");
    expect(within(row).getByText("Request")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Accept" })).toBeEnabled();
  });
});

describe("HostReservations commission fixed on accept", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("shows the commission from the accept answer without a reload", async () => {
    updateInquiryStatus.mockResolvedValue({
      bookingId: "site-request",
      status: "Awaiting Payment",
      declinedCount: 0,
      paymentLink: { url: PAYMENT_URL, emailed: true },
      commission: { rate: "0.0490", amountCents: 12005 },
    });

    await acceptTheRequest();

    const row = screen.getByText("Request Guest").closest("tr");
    await waitFor(() => expect(within(row).getByText("€120.05")).toBeInTheDocument());
    expect(within(row).queryByText("Set on accept")).toBeNull();
  });
});
