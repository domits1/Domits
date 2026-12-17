import React from "react";
import { render, screen } from "@testing-library/react";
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

  test("shows the first five runs and counts the others", () => {
    const conflicts = ["01", "02", "03", "04", "05", "06", "07"].map((month) =>
      range(`2027-${month}-10`, `2027-${month}-10`, 1)
    );

    render(<ConflictsCard conflicts={conflicts} />);

    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByText("and 2 more")).toBeInTheDocument();
  });
});
