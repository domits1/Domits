import React from "react";
import { render, screen, within } from "@testing-library/react";
import OccupancyCard from "./OccupancyCard";

const pad = (value) => `${value}`.padStart(2, "0");

describe("OccupancyCard", () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date(Date.UTC(2026, 11, 16, 12)));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("lists the next six months, starting with this month", () => {
    render(<OccupancyCard bookedDateKeys={[]} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByText("Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("May 2027")).toBeInTheDocument();
  });

  test("shows how many nights are booked in a month", () => {
    const booked = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((day) => `2026-12-${pad(day)}`);

    render(<OccupancyCard bookedDateKeys={booked} />);

    const [december, january] = screen.getAllByRole("listitem");
    expect(within(december).getByText("10 of 31 nights (32%)")).toBeInTheDocument();
    expect(within(january).getByText("0 of 31 nights (0%)")).toBeInTheDocument();
  });

  test("shows no bookings when the property has none yet", () => {
    render(<OccupancyCard />);

    expect(screen.getAllByText(/^0 of \d+ nights \(0%\)$/)).toHaveLength(6);
  });

  test("shows no numbers while the bookings are loading", () => {
    render(<OccupancyCard bookedDateKeys={[]} bookingsStatus="loading" />);

    expect(screen.getByText("Loading bookings...")).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  test("shows no numbers when the bookings could not be loaded", () => {
    render(<OccupancyCard bookedDateKeys={[]} bookingsStatus="failed" />);

    expect(screen.getByText("Bookings are not available right now.")).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  test("says that nights you blocked are not taken out of the month", () => {
    render(<OccupancyCard bookedDateKeys={[]} />);

    expect(screen.getByText(/Nights you blocked are not taken out/)).toBeInTheDocument();
  });

  test("starts with the new month after the month has changed", () => {
    const { rerender } = render(<OccupancyCard bookedDateKeys={[]} />);
    expect(screen.getByText("Dec 2026")).toBeInTheDocument();

    jest.setSystemTime(new Date(Date.UTC(2027, 0, 2, 12)));
    rerender(<OccupancyCard bookedDateKeys={[]} />);

    expect(screen.queryByText("Dec 2026")).not.toBeInTheDocument();
    expect(screen.getByText("Jan 2027")).toBeInTheDocument();
  });
});
