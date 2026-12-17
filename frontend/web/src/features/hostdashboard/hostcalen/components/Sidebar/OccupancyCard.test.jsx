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
});
