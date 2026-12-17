import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import CalendarGrid from "./CalendarGrid";
import { getMonthMatrix } from "../utils/date";

const renderGrid = (view, cursor, props = {}) =>
  render(
    <CalendarGrid
      view={view}
      cursor={cursor}
      monthGrid={getMonthMatrix(cursor)}
      onPrev={() => {}}
      onNext={() => {}}
      {...props}
    />
  );

// Only the day cells are toggle buttons (they carry aria-pressed).
const dayButtons = () => screen.getAllByRole("button", { pressed: false });

describe("CalendarGrid views", () => {
  const dayInDecember = new Date(Date.UTC(2026, 11, 16));

  test("the month view shows the whole month grid", () => {
    renderGrid("month", new Date(Date.UTC(2026, 11, 1)));

    expect(screen.getByRole("heading", { name: "December 2026" })).toBeInTheDocument();
    expect(dayButtons()).toHaveLength(42);
  });

  test("the week view shows only the seven days of the week of the cursor", () => {
    renderGrid("week", dayInDecember);

    expect(screen.getByRole("heading", { name: "Dec 14 - Dec 20, 2026" })).toBeInTheDocument();
    expect(dayButtons()).toHaveLength(7);
    expect(screen.getByText("Mon")).toBeInTheDocument();
    expect(screen.getByText("Sun")).toBeInTheDocument();
  });

  test("the week view names its navigation after the week", () => {
    const onPrev = jest.fn();
    const onNext = jest.fn();
    renderGrid("week", dayInDecember, { onPrev, onNext });

    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));

    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("navigation", { name: "Week navigation" })).toBeInTheDocument();
  });

  test("the month and year views keep their navigation names", () => {
    const { unmount } = renderGrid("month", new Date(Date.UTC(2026, 11, 1)));
    expect(screen.getByRole("button", { name: "Next month" })).toBeInTheDocument();
    unmount();

    renderGrid("year", new Date(Date.UTC(2026, 11, 1)));
    expect(screen.getByRole("button", { name: "Next year" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Year navigation" })).toBeInTheDocument();
  });

  test("a week over the end of a month shows no day of it as outside the month", () => {
    renderGrid("week", new Date(Date.UTC(2026, 11, 28)));

    expect(screen.getByRole("heading", { name: "Dec 28, 2026 - Jan 3, 2027" })).toBeInTheDocument();
    dayButtons().forEach((day) => expect(day).not.toHaveClass("hc-cell--outside"));
  });

  test("the month view still shows the days of the next and previous month as outside", () => {
    renderGrid("month", new Date(Date.UTC(2026, 11, 1)));

    expect(dayButtons()[0]).toHaveClass("hc-cell--outside");
  });

  test("a selected day in the week view reaches onDateSelect", () => {
    const onDateSelect = jest.fn();
    renderGrid("week", dayInDecember, { onDateSelect });

    fireEvent.click(dayButtons()[2]);

    expect(onDateSelect).toHaveBeenCalledWith({ key: "2026-12-16" });
  });
});
