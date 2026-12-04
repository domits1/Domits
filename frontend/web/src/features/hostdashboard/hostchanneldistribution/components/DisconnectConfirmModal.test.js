import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import DisconnectConfirmModal from "./DisconnectConfirmModal";
import { DISMISS_ACTIONS } from "./modalTestHelpers";

const PLATFORMS = {
  BookingCom: { otaCode: "BookingCom", name: "Booking.com" },
  Airbnb: { otaCode: "Airbnb", name: "Airbnb" },
  Vrbo: { otaCode: "Vrbo", name: "Vrbo" },
};

const renderModal = (props = {}) => {
  const onConfirm = jest.fn();
  const onClose = jest.fn();
  render(
    <DisconnectConfirmModal
      platform={PLATFORMS.Airbnb}
      upcomingBookingCount={0}
      onConfirm={onConfirm}
      onClose={onClose}
      {...props}
    />
  );
  return { onConfirm, onClose };
};

describe("DisconnectConfirmModal", () => {
  test.each([
    ["BookingCom", "Turn off Booking.com?", "reopen your dates in the Booking.com extranet"],
    ["Vrbo", "Turn off Vrbo?", "reopen your dates in your Vrbo calendar"],
  ])("%s: names the platform in the title and says where to reopen the dates", (otaCode, title, reopen) => {
    renderModal({ platform: PLATFORMS[otaCode] });

    expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(reopen))).toBeInTheDocument();
    expect(screen.getByText(/Existing bookings stay valid/)).toBeInTheDocument();
    expect(screen.getByText(/You can turn .* on again later\./)).toBeInTheDocument();
  });

  test.each([
    [1, "You have 1 upcoming booking from Airbnb."],
    [4, "You have 4 upcoming bookings from Airbnb."],
  ])("with %i upcoming bookings it shows: %s", (count, sentence) => {
    renderModal({ upcomingBookingCount: count });

    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  test("without upcoming bookings it shows no such line", () => {
    renderModal({ upcomingBookingCount: 0 });

    expect(screen.queryByText(/upcoming/)).not.toBeInTheDocument();
  });

  describe("Airbnb", () => {
    const CHECKBOX = "I have snoozed or unlisted this listing on Airbnb.";
    const turnOff = () => screen.getByRole("button", { name: "Turn off" });

    test("warns that the listing reopens with Airbnb's own prices and calendar", () => {
      renderModal({ platform: PLATFORMS.Airbnb });

      expect(screen.getByText(/reopen on Airbnb with Airbnb's own prices and calendar/)).toBeInTheDocument();
      expect(screen.queryByText(/closed for new bookings/)).not.toBeInTheDocument();
    });

    test("Turn off stays disabled until the checkbox is ticked, and is disabled again when it is unticked", async () => {
      const user = userEvent.setup();
      const { onConfirm } = renderModal({ platform: PLATFORMS.Airbnb });
      expect(turnOff()).toBeDisabled();

      await user.click(screen.getByRole("checkbox", { name: CHECKBOX }));
      expect(turnOff()).toBeEnabled();
      await user.click(screen.getByRole("checkbox", { name: CHECKBOX }));
      expect(turnOff()).toBeDisabled();

      await user.click(turnOff());
      expect(onConfirm).not.toHaveBeenCalled();
    });

    test("a ticked checkbox lets Turn off confirm once", async () => {
      const user = userEvent.setup();
      const { onConfirm } = renderModal({ platform: PLATFORMS.Airbnb });

      await user.click(screen.getByRole("checkbox", { name: CHECKBOX }));
      await user.click(turnOff());

      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    test("Cancel still works with the box unticked", async () => {
      const user = userEvent.setup();
      const { onClose } = renderModal({ platform: PLATFORMS.Airbnb });

      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  test.each(["BookingCom", "Vrbo"])("%s has no checkbox, and Turn off is enabled at once", (otaCode) => {
    renderModal({ platform: PLATFORMS[otaCode] });

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn off" })).toBeEnabled();
  });

  test("Turn off calls onConfirm once and does not close", async () => {
    const user = userEvent.setup();
    const { onConfirm, onClose } = renderModal({ platform: PLATFORMS.Vrbo });

    await user.click(screen.getByRole("button", { name: "Turn off" }));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  test.each(DISMISS_ACTIONS)("%s closes without confirming", async (_name, dismiss) => {
    const user = userEvent.setup();
    const { onConfirm, onClose } = renderModal();

    await dismiss(user);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
