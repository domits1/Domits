/**
 * @jest-environment jsdom
 */

import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import HostReservationDetails from "./HostReservationDetails";
import getReservationsFromToken from "./services/getReservationsFromToken.js";
import downloadReservationReceiptPdf from "./services/downloadReservationReceiptPdf.js";
import { placeholderImage } from "../../utils/accommodationImage.js";

jest.mock("../../services/getAccessToken.js", () => ({ getAccessToken: () => "token", getCognitoUserId: () => null }));
jest.mock("./services/getReservationsFromToken.js", () => jest.fn());
jest.mock("react-toastify", () => ({ toast: { error: () => {}, success: () => {} } }));
jest.mock("./services/downloadReservationReceiptPdf.js", () => jest.fn());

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
  createdat: Date.UTC(2026, 9, 13, 12),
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
    String(url).includes("hostDashboard/single") && listing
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

describe("the payment of a website request per status", () => {
  const paymentText = (text) => screen.getAllByText(text).at(-1);

  test.each([
    ["Inquiry", "Total", "Pending request"],
    ["Awaiting Payment", "Total to pay", "Awaiting payment"],
    ["Failed", "Total", "Payment failed"],
    ["Declined", "Total", "Request declined"],
  ])(
    "a %s request shows its stored total as %s, says %s and shows no payment method or date",
    async (status, totalLabel, text) => {
      await renderDetailsFor({ ...WEBSITE_REQUEST, status });

      expect(screen.getByText(totalLabel).nextElementSibling.textContent).toBe("€2,450.00");
      expect(screen.queryByText("Total paid")).toBeNull();
      expect(screen.queryByText("€200.00")).toBeNull();
      expect(paymentText(text).nextElementSibling.textContent).toBe("");
      expect(screen.queryByText("Method")).toBeNull();
      expect(screen.queryByText("Card")).toBeNull();
      expect(screen.queryByText("Payment declined")).toBeNull();
    }
  );

  test("a paid website request shows Total paid and the method, but no payment date it does not know", async () => {
    await renderDetailsFor({ ...WEBSITE_REQUEST, status: "Paid" });

    expect(screen.getByText("Total paid").nextElementSibling.textContent).toBe("€2,450.00");
    expect(paymentText("Payment received").nextElementSibling.textContent).toBe("");
    expect(screen.getByText("Booked on 13 Oct")).toBeInTheDocument();
    expect(screen.getByText("Card")).toBeInTheDocument();
  });

  test("a marketplace request keeps the total worked out from the listing rate", async () => {
    await renderDetailsFor({ ...MARKETPLACE_REQUEST, total_price: 2450 });

    expect(screen.getByText("Total").nextElementSibling.textContent).toBe("€200.00");
  });

  test.each([
    [null, "-"],
    [0, "€0.00"],
  ])("a marketplace request on a listing with rate %p shows the total as %s", async (rate, expected) => {
    await renderDetailsFor({ ...MARKETPLACE_REQUEST, rate });

    expect(screen.getByText("Total").nextElementSibling.textContent).toBe(expected);
  });

  test("the receipt of a request carries no made-up payment method or date", async () => {
    await renderDetailsFor({ ...WEBSITE_REQUEST, status: "Declined" });
    fireEvent.click(screen.getByRole("button", { name: /Download receipt/ }));

    await waitFor(() =>
      expect(downloadReservationReceiptPdf).toHaveBeenCalledWith(
        expect.objectContaining({
          total: 2450,
          showPriceBreakdown: false,
          paymentStatusLabel: "Request declined",
          paymentMethod: null,
          paymentDate: null,
        })
      )
    );
  });
});

describe("the confirmation of a website request", () => {
  test("is the reference the guest got", async () => {
    await renderDetailsFor({ ...WEBSITE_REQUEST, public_booking_ref: "DBW-ABCDEFGHJK" });

    expect(screen.getByText("Confirmation: DBW-ABCDEFGHJK")).toBeInTheDocument();
  });

  test("is the start of the reservation id when there is no reference", async () => {
    await renderDetailsFor(WEBSITE_REQUEST);

    expect(screen.getByText("Confirmation: site-r")).toBeInTheDocument();
  });
});

describe("the requests the reservation details make", () => {
  const requested = (fragment) => global.fetch.mock.calls.some(([url]) => String(url).includes(fragment));

  test("ask no guest profile for a website guest and show the guest stored on the booking", async () => {
    await renderDetailsFor(WEBSITE_REQUEST);

    expect(requested("GetUserInfo")).toBe(false);
    expect(screen.getByText("Site Guest")).toBeInTheDocument();
    expect(screen.getByText("guest@example.test")).toBeInTheDocument();
  });

  test("ask no public listing summary when the host's own listing details load, and still show the property", async () => {
    await renderDetailsFor(WEBSITE_REQUEST, { ...LISTING, images: ["https://images.test/apartment.jpg"] });

    expect(requested("listingDetails")).toBe(false);
    expect(screen.getByAltText("Test Apartment").getAttribute("src")).toBe("https://images.test/apartment.jpg");
    expect(screen.getByText("Amsterdam, Netherlands")).toBeInTheDocument();
  });

  test("ask no public listing summary for a website request when the host's listing details fail either", async () => {
    await renderDetailsFor(WEBSITE_REQUEST, null);

    expect(requested("listingDetails")).toBe(false);
    expect(screen.getByAltText("Test Apartment").getAttribute("src")).toBe(placeholderImage);
    expect(screen.getByText("Amsterdam, Netherlands")).toBeInTheDocument();
  });

  test("fall back to the public listing summary for a marketplace booking when the host's listing details fail", async () => {
    await renderDetailsFor(MARKETPLACE_REQUEST, null);

    expect(requested("listingDetails")).toBe(true);
  });

  test.each([
    [WEBSITE_REQUEST, 0],
    [MARKETPLACE_REQUEST, 1],
  ])("leave out the empty phone line of a website guest only: %#", async (booking, unavailableLines) => {
    await renderDetailsFor(booking);

    const guestInfo = screen.getByText("Site Guest").parentElement;
    expect(within(guestInfo).queryAllByText("Unavailable")).toHaveLength(unavailableLines);
  });

  test("still ask the guest profile of a Domits guest", async () => {
    await renderDetailsFor({ ...MARKETPLACE_REQUEST, guestid: "guest-1" });

    expect(requested("GetUserInfo")).toBe(true);
  });
});
