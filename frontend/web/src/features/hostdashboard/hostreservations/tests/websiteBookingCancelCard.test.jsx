import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import WebsiteBookingCancelCard from "../components/WebsiteBookingCancelCard";
import { updateInquiryStatus } from "../../services/reservationService.js";
import { getAccessToken } from "../../../../services/getAccessToken.js";
import hostReservationDetailsTranslations from "../../translations/hostReservationDetailsTranslations.js";

jest.mock("../../services/reservationService.js", () => ({ updateInquiryStatus: jest.fn() }));
jest.mock("../../../../services/getAccessToken.js", () => ({ getAccessToken: jest.fn() }));

const t = hostReservationDetailsTranslations.en.websiteCancel;

const renderCard = ({ isPaid = true, onCancelled = jest.fn() } = {}) => {
  render(
    <WebsiteBookingCancelCard
      bookingId="booking-1"
      isPaid={isPaid}
      amountLabel="€2,450.00"
      onCancelled={onCancelled}
      t={t}
    />
  );
  return { onCancelled };
};

const openConfirm = () => fireEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
const confirmCancel = () => fireEvent.click(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1));

beforeEach(() => {
  getAccessToken.mockReturnValue("token");
  updateInquiryStatus.mockReset();
});

describe("cancelling a website booking from the reservation page", () => {
  test("asks to confirm with the full refund and that it cannot be undone, then cancels once", async () => {
    const result = { bookingId: "booking-1", status: "Cancelled", refund: { status: "refunded", amountCents: 245000 } };
    updateInquiryStatus.mockResolvedValue(result);
    const { onCancelled } = renderCard();

    openConfirm();

    expect(screen.getByText("The guest gets a full refund of €2,450.00. This cannot be undone.")).toBeInTheDocument();
    confirmCancel();
    confirmCancel();

    await waitFor(() => expect(onCancelled).toHaveBeenCalledWith(result));
    expect(updateInquiryStatus).toHaveBeenCalledTimes(1);
    expect(updateInquiryStatus).toHaveBeenCalledWith("booking-1", "cancel-website-booking", "token");
    expect(screen.queryByText("Cancel this booking?")).toBeNull();
  });

  test("sends one cancel request when the confirm button is clicked twice before the page updates", async () => {
    updateInquiryStatus.mockResolvedValue({ bookingId: "booking-1", status: "Cancelled", refund: null });
    const { onCancelled } = renderCard();
    openConfirm();
    const confirmButton = screen.getAllByRole("button", { name: "Cancel booking" }).at(-1);

    act(() => {
      confirmButton.click();
      confirmButton.click();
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
    const refusal = Object.assign(new Error("Request failed"), {
      response: {
        message:
          "The guest has just paid. Reload the page; you can then cancel the paid booking and the guest gets a full refund.",
      },
    });
    updateInquiryStatus.mockRejectedValue(refusal);
    const { onCancelled } = renderCard();

    openConfirm();
    confirmCancel();

    expect(await screen.findByRole("alert")).toHaveTextContent(refusal.response.message);
    expect(onCancelled).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: "Cancel booking" }).at(-1)).toBeEnabled();
  });

  test.each([
    ["the request fails without a reason", () => updateInquiryStatus.mockRejectedValue(new Error("Network down"))],
    ["the host is signed out", () => getAccessToken.mockReturnValue(null)],
  ])("shows a general message when %s", async (_case, arrange) => {
    arrange();
    renderCard();

    openConfirm();
    confirmCancel();

    expect(await screen.findByRole("alert")).toHaveTextContent("The booking could not be cancelled. Please try again.");
  });

  test("keeps the booking without a request when the host changes their mind", () => {
    renderCard();

    openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Keep booking" }));

    expect(screen.queryByText("Cancel this booking?")).toBeNull();
    expect(updateInquiryStatus).not.toHaveBeenCalled();
  });
});
