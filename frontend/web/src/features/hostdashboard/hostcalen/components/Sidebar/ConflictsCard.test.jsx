import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import ConflictsCard from "./ConflictsCard";

const range = (fromKey, toKey, nights) => ({ fromKey, toKey, nights });

describe("ConflictsCard", () => {
  test("shows nothing when there are no conflicts", () => {
    const { container } = render(<ConflictsCard conflicts={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  test("shows nothing without a list", () => {
    const { container } = render(<ConflictsCard />);

    expect(container).toBeEmptyDOMElement();
  });

  test("names a run of nights and a single night", () => {
    render(<ConflictsCard conflicts={[range("2026-12-24", "2026-12-26", 3), range("2027-01-05", "2027-01-05", 1)]} />);

    expect(screen.getByRole("region", { name: "Calendar conflicts" })).toBeInTheDocument();
    expect(screen.getByText("Dec 24, 2026 - Dec 26, 2026 (3 nights)")).toBeInTheDocument();
    expect(screen.getByText("Jan 5, 2027 (1 night)")).toBeInTheDocument();
  });

  test("shows the first five runs and a button for the others", () => {
    const conflicts = ["01", "02", "03", "04", "05", "06", "07"].map((month) =>
      range(`2027-${month}-10`, `2027-${month}-10`, 1)
    );

    render(<ConflictsCard conflicts={conflicts} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Show 2 more" })).toBeInTheDocument();
  });

  test("shows all runs after Show more and goes back after Show fewer", () => {
    const conflicts = ["01", "02", "03", "04", "05", "06", "07"].map((month) =>
      range(`2027-${month}-10`, `2027-${month}-10`, 1)
    );
    render(<ConflictsCard conflicts={conflicts} />);

    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));

    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
  });

  test("has no button when five runs or fewer fit", () => {
    render(<ConflictsCard conflicts={[range("2027-01-10", "2027-01-10", 1)]} />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  test("says that conflicts cannot be checked when the bookings are not available", () => {
    render(<ConflictsCard conflicts={[]} bookingsStatus="failed" />);

    expect(screen.getByRole("region", { name: "Calendar conflicts" })).toBeInTheDocument();
    expect(screen.getByText(/Conflicts cannot be checked right now/)).toBeInTheDocument();
  });

  test("shows nothing while the bookings are still loading and there is no conflict", () => {
    const { container } = render(<ConflictsCard conflicts={[]} bookingsStatus="loading" />);

    expect(container).toBeEmptyDOMElement();
  });
});
