import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RecurringBlockCard from "./RecurringBlockCard";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

describe("RecurringBlockCard", () => {
  test("cannot block until a weekday is chosen", () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn()} />);

    expect(screen.getByRole("button", { name: "Block these days" })).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));

    expect(screen.getByRole("button", { name: "Block these days" })).toBeEnabled();
  });

  test("blocks the chosen weekdays from today until the chosen date", async () => {
    const onBlockWeekdays = jest.fn().mockResolvedValue(3);
    render(<RecurringBlockCard onBlockWeekdays={onBlockWeekdays} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Friday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    expect(onBlockWeekdays).toHaveBeenCalledWith({
      weekdays: [0, 4],
      fromKey: expect.stringMatching(DATE_KEY),
      untilKey: expect.stringMatching(DATE_KEY),
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Blocked 3 days."));
  });

  test("says so when there is nothing to block", async () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn().mockResolvedValue(0)} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Sunday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("No days to block"));
  });

  test("uses the singular for one day", async () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn().mockResolvedValue(1)} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Blocked 1 day."));
  });

  test("shows no count before the save has finished", async () => {
    let finishSave;
    const onBlockWeekdays = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<RecurringBlockCard onBlockWeekdays={onBlockWeekdays} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    finishSave(3);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Blocked 3 days."));
  });

  test("cannot be sent a second time while the save runs", async () => {
    let finishSave;
    const onBlockWeekdays = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<RecurringBlockCard onBlockWeekdays={onBlockWeekdays} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    expect(screen.getByRole("button", { name: "Block these days" })).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Until"));
    expect(onBlockWeekdays).toHaveBeenCalledTimes(1);

    finishSave(3);
    await waitFor(() => expect(screen.getByRole("button", { name: "Block these days" })).toBeEnabled());
  });

  test("does not show the count of a save when the host changed the weekdays meanwhile", async () => {
    let finishSave;
    const onBlockWeekdays = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<RecurringBlockCard onBlockWeekdays={onBlockWeekdays} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Tuesday" }));
    finishSave(3);

    await waitFor(() => expect(screen.getByRole("button", { name: "Block these days" })).toBeEnabled());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("shows no count when the save failed", async () => {
    const onBlockWeekdays = jest.fn().mockResolvedValue(null);
    render(<RecurringBlockCard onBlockWeekdays={onBlockWeekdays} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    await waitFor(() => expect(onBlockWeekdays).toHaveBeenCalled());
    await onBlockWeekdays.mock.results[0].value;
    await waitFor(() => expect(screen.getByRole("button", { name: "Block these days" })).toBeEnabled());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("cannot block with a date in the past", () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn()} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.change(screen.getByLabelText("Until"), { target: { value: "2020-01-01" } });

    expect(screen.getByRole("button", { name: "Block these days" })).toBeDisabled();
  });
});
