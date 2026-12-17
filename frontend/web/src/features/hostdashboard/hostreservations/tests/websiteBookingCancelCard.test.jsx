import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import WebsiteBookingCancelCard from "../components/WebsiteBookingCancelCard";
import { updateInquiryStatus } from "../../services/reservationService.js";
import { getAccessToken } from "../../../../services/getAccessToken.js";
import hostReservationDetailsTranslations from "../../translations/hostReservationDetailsTranslations.js";

jest.mock("../../services/reservationService.js", () => ({ updateInquiryStatus: jest.fn() }));
jest.mock("../../../../services/getAccessToken.js", () => ({ getAccessToken: jest.fn() }));

const t = hostReservationDetailsTranslations.en.websiteCancel;
const NOT_CANCELLED = "The booking was not cancelled. Please try again.";
const UNCONFIRMED =
  "We could not confirm the cancellation. Reload the page to see whether the booking is cancelled before you try again.";
const SIGNED_OUT = "You are signed out. Sign in again, then cancel the booking.";

const renderCard = ({ isPaid = true, onCancelled = jest.fn() } = {}) => {
  render(
    <WebsiteBookingCancelCard
      bookingId="booking-1"
      isPaid={isPaid}
      refundAmount={2450}
      formatAmount={(amount) => `€${amount.toLocaleString("en", { minimumFractionDigits: 2 })}`}
      onCancelled={onCancelled}
      t={t}
    />
  );
  return { onCancelled };
};

const requestFailure = (status, response) =>
  Object.assign(new Error(`Request failed: ${status}`), { status, response });
const openConfirm = () => fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
const confirmCancel = () => fireEvent.click(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1));
const confirmButton = () => screen.getAllByRole("button", { name: "Cancel booking" }).at(-1);

beforeEach(() => {
  getAccessToken.mockReturnValue("token");
  updateInquiryStatus.mockReset();
});

describe("cancelling a website booking from the reservation page", () => {
  test("asks to confirm with the full refund and that it cannot be undone, then cancels", async () => {
    const result = { bookingId: "booking-1", status: "Cancelled", refund: { status: "refunded", amountCents: 245000 } };
    updateInquiryStatus.mockResolvedValue(result);
    const { onCancelled } = renderCard();

    openConfirm();

    expect(screen.getByText("The guest gets a full refund of €2,450.00. This cannot be undone.")).toBeInTheDocument();
    confirmCancel();

    await waitFor(() => expect(onCancelled).toHaveBeenCalledWith(result));
    expect(updateInquiryStatus).toHaveBeenCalledWith("booking-1", "cancel-website-booking", "token");
    expect(screen.queryByText("Cancel this booking?")).toBeNull();
  });

  test("sends one cancel request when the confirm button is clicked twice before the page updates", async () => {
    updateInquiryStatus.mockResolvedValue({ bookingId: "booking-1", status: "Cancelled", refund: null });
    const { onCancelled } = renderCard();
    openConfirm();
    const button = confirmButton();

    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => expect(onCancelled).toHaveBeenCalled());
    expect(updateInquiryStatus).toHaveBeenCalledTimes(1);
  });

  test("tells the host that an unpaid booking's payment link stops working", () => {
    renderCard({ isPaid: false });

    openConfirm();

    expect(
      screen.getByText("The guest's payment link stops working and nothing is charged. This cannot be undone.")
    ).toBeInTheDocument();
  });

  test("shows the reason when the cancel is refused, and keeps the booking", async () => {
    const reason =
      "The guest has just paid. Reload the page; you can then cancel the paid booking and the guest gets a full refund.";
    updateInquiryStatus.mockRejectedValue(requestFailure(409, { message: reason }));
    const { onCancelled } = renderCard();

    openConfirm();
    confirmCancel();

    expect(await screen.findByRole("alert")).toHaveTextContent(reason);
    expect(onCancelled).not.toHaveBeenCalled();
    expect(confirmButton()).toBeEnabled();
  });

  test.each([
    [
      "a refusal without a reason",
      () => updateInquiryStatus.mockRejectedValue(requestFailure(409, null)),
      NOT_CANCELLED,
    ],
    [
      "an error the booking service caught",
      () => updateInquiryStatus.mockRejectedValue(requestFailure(500, { message: "Nothing changed." })),
      NOT_CANCELLED,
    ],
    [
      "a gateway timeout",
      () => updateInquiryStatus.mockRejectedValue(requestFailure(504, { message: "Endpoint request timed out" })),
      UNCONFIRMED,
    ],
    [
      "a crashed booking service",
      () => updateInquiryStatus.mockRejectedValue(requestFailure(502, { message: "Internal server error" })),
      UNCONFIRMED,
    ],
    ["a lost connection", () => updateInquiryStatus.mockRejectedValue(new TypeError("Failed to fetch")), UNCONFIRMED],
    ["an answer that does not confirm the cancel", () => updateInquiryStatus.mockResolvedValue(null), UNCONFIRMED],
    [
      "a missing sign-in",
      () => updateInquiryStatus.mockRejectedValue(requestFailure(401, { message: "Missing Authorization header." })),
      SIGNED_OUT,
    ],
    ["a signed-out host", () => getAccessToken.mockReturnValue(null), SIGNED_OUT],
  ])("after %s, tells the host what happened and what to do, and keeps the booking", async (_case, arrange, text) => {
    arrange();
    const { onCancelled } = renderCard();

    openConfirm();
    confirmCancel();

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(onCancelled).not.toHaveBeenCalled();
    expect(confirmButton()).toBeEnabled();
  });

  test("stops waiting after 35 seconds without an answer and tells the host to check before trying again", async () => {
    jest.useFakeTimers();
    try {
      updateInquiryStatus.mockReturnValue(new Promise(() => {}));
      const { onCancelled } = renderCard();
      openConfirm();
      confirmCancel();

      await act(async () => {
        jest.advanceTimersByTime(34999);
      });
      expect(screen.getByRole("button", { name: "Cancelling..." })).toBeDisabled();
      expect(screen.queryByRole("alert")).toBeNull();

      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(screen.getByRole("alert")).toHaveTextContent(UNCONFIRMED);
      expect(onCancelled).not.toHaveBeenCalled();
      expect(confirmButton()).toBeEnabled();
    } finally {
      jest.useRealTimers();
    }
  });

  test("keeps the booking without a request when the host changes their mind", () => {
    renderCard();

    openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Keep booking" }));

    expect(screen.queryByText("Cancel this booking?")).toBeNull();
    expect(updateInquiryStatus).not.toHaveBeenCalled();
  });
});
