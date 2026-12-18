import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ConnectChecklistModal from "./ConnectChecklistModal";
import { DISMISS_ACTIONS } from "./modalTestHelpers";

const PLATFORM = { otaCode: "Airbnb", name: "Airbnb" };

const renderModal = () => {
  const onContinue = jest.fn();
  const onClose = jest.fn();
  render(<ConnectChecklistModal platform={PLATFORM} onContinue={onContinue} onClose={onClose} />);
  return { onContinue, onClose };
};

describe("ConnectChecklistModal", () => {
  test("shows one unticked checkbox per line of the platform's checklist, and Continue disabled", () => {
    renderModal();

    expect(screen.getByRole("dialog", { name: "Connect Airbnb" })).toBeInTheDocument();
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(2);
    boxes.forEach((box) => expect(box).not.toBeChecked());
    expect(screen.getByRole("checkbox", { name: "I am the owner of the Airbnb account, not a co-host" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /disconnect only with the switch/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  test("says under the title that the listing must already exist on the platform", () => {
    renderModal();

    expect(screen.getByText("Your listing must already exist on Airbnb.")).toBeInTheDocument();
  });

  test("shows the platform's logo above the title, as decoration", () => {
    renderModal();

    const logo = screen.getByRole("dialog").querySelector("img.chdist-modal__logo");
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute("alt", "");
    const title = screen.getByRole("heading", { name: "Connect Airbnb" });
    expect(logo.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("links under the checkboxes to the platform's guide, in a new tab", () => {
    renderModal();

    const link = screen.getByRole("link", { name: "How do I do this?" });
    expect(link).toHaveAttribute("href", "/hostdashboard/distribution/guide/airbnb");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    const lastBox = screen.getAllByRole("checkbox").at(-1);
    expect(lastBox.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("clicking the guide link ticks nothing, and neither continues nor closes", async () => {
    const user = userEvent.setup();
    const { onContinue, onClose } = renderModal();
    const link = screen.getByRole("link", { name: "How do I do this?" });
    // jsdom cannot open a tab; stop the navigation so only the effect on the popup is tested.
    link.addEventListener("click", (event) => event.preventDefault());

    await user.click(link);

    screen.getAllByRole("checkbox").forEach((box) => expect(box).not.toBeChecked());
    expect(onContinue).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test("a platform without a guide shows no guide link", () => {
    render(
      <ConnectChecklistModal
        platform={{ otaCode: "GoogleVacationRentals", name: "Google Vacation Rentals" }}
        onContinue={jest.fn()}
        onClose={jest.fn()}
      />
    );

    expect(screen.queryByRole("link", { name: "How do I do this?" })).not.toBeInTheDocument();
  });

  test("puts each line in its own row", () => {
    renderModal();

    const rows = screen.getByRole("dialog").querySelectorAll(".chdist-checklist__row");
    expect(rows).toHaveLength(2);
  });

  test("Continue stays disabled until every line is ticked, and unticking one disables it again", async () => {
    const user = userEvent.setup();
    renderModal();
    const [first, second] = screen.getAllByRole("checkbox");

    await user.click(first);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

    await user.click(second);
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();

    await user.click(first);
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  test("Continue calls onContinue once and does not close", async () => {
    const user = userEvent.setup();
    const { onContinue, onClose } = renderModal();
    for (const box of screen.getAllByRole("checkbox")) await user.click(box);

    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  test("the Vrbo checklist shows what to do about existing Vrbo bookings", () => {
    render(
      <ConnectChecklistModal platform={{ otaCode: "Vrbo", name: "Vrbo" }} onContinue={jest.fn()} onClose={jest.fn()} />
    );

    expect(screen.getByText(/Block those dates in your Domits calendar before you connect/)).toBeInTheDocument();
  });

  test("a checklist without a note shows none", () => {
    renderModal();

    expect(screen.queryByText(/Block those dates/)).not.toBeInTheDocument();
  });

  test.each(DISMISS_ACTIONS)("%s closes without continuing", async (_name, dismiss) => {
    const user = userEvent.setup();
    const { onContinue, onClose } = renderModal();
    for (const box of screen.getAllByRole("checkbox")) await user.click(box);

    await dismiss(user);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onContinue).not.toHaveBeenCalled();
  });
});
