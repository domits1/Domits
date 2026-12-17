import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import RecurringBlockCard from "./RecurringBlockCard";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

describe("RecurringBlockCard", () => {
  test("cannot block until a weekday is chosen", () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn()} />);

    expect(screen.getByRole("button", { name: "Block these days" })).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));

    expect(screen.getByRole("button", { name: "Block these days" })).toBeEnabled();
  });

  test("blocks the chosen weekdays from today until the chosen date", () => {
    const onBlockWeekdays = jest.fn(() => 3);
    render(<RecurringBlockCard onBlockWeekdays={onBlockWeekdays} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Friday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    expect(onBlockWeekdays).toHaveBeenCalledWith({
      weekdays: [0, 4],
      fromKey: expect.stringMatching(DATE_KEY),
      untilKey: expect.stringMatching(DATE_KEY),
    });
    expect(screen.getByRole("status")).toHaveTextContent("Blocked 3 days.");
  });

  test("says so when there is nothing to block", () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn(() => 0)} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Sunday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    expect(screen.getByRole("status")).toHaveTextContent("No days to block");
  });

  test("uses the singular for one day", () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn(() => 1)} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.click(screen.getByRole("button", { name: "Block these days" }));

    expect(screen.getByRole("status")).toHaveTextContent("Blocked 1 day.");
  });

  test("cannot block with a date in the past", () => {
    render(<RecurringBlockCard onBlockWeekdays={jest.fn()} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Monday" }));
    fireEvent.change(screen.getByLabelText("Until"), { target: { value: "2020-01-01" } });

    expect(screen.getByRole("button", { name: "Block these days" })).toBeDisabled();
  });
});
