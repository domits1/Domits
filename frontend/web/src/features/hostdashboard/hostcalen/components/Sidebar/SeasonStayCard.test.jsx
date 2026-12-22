import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SeasonStayCard from "./SeasonStayCard";

const fill = ({ from, until, min, max }) => {
  if (from) fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  if (until) fireEvent.change(screen.getByLabelText("Until"), { target: { value: until } });
  if (min !== undefined) fireEvent.change(screen.getByLabelText("Minimum stay (nights)"), { target: { value: min } });
  if (max !== undefined) fireEvent.change(screen.getByLabelText("Maximum stay (nights)"), { target: { value: max } });
};

const submitButton = () => screen.getByRole("button", { name: "Set the stay rules" });

describe("SeasonStayCard", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "setTimeout", "clearTimeout"] }).setSystemTime(
      new Date(Date.UTC(2026, 11, 22, 12))
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("cannot be sent until a stay is filled in", () => {
    render(<SeasonStayCard onSetSeasonStay={jest.fn()} />);

    expect(submitButton()).toBeDisabled();

    fill({ min: "3" });

    expect(submitButton()).toBeEnabled();
  });

  test("can be sent with only a maximum stay", () => {
    render(<SeasonStayCard onSetSeasonStay={jest.fn()} />);

    fill({ max: "14" });

    expect(submitButton()).toBeEnabled();
  });

  test("cannot be sent with a stay below one night or a maximum below the minimum", () => {
    render(<SeasonStayCard onSetSeasonStay={jest.fn()} />);

    fill({ min: "0" });
    expect(submitButton()).toBeDisabled();

    fill({ min: "5", max: "3" });
    expect(submitButton()).toBeDisabled();
  });

  test("cannot be sent when the season starts in the past, ends before it starts, or is longer than a year", () => {
    render(<SeasonStayCard onSetSeasonStay={jest.fn()} />);
    fill({ min: "3", from: "2026-12-10" });
    expect(submitButton()).toBeDisabled();

    fill({ from: "2026-12-25", until: "2026-12-24" });
    expect(submitButton()).toBeDisabled();

    fill({ until: "2028-02-01" });
    expect(submitButton()).toBeDisabled();
  });

  test("sends the season and shows how many days changed after the save", async () => {
    const onSetSeasonStay = jest.fn().mockResolvedValue(8);
    render(<SeasonStayCard onSetSeasonStay={onSetSeasonStay} />);

    fill({ from: "2026-12-26", until: "2027-01-02", min: "3", max: "14" });
    fireEvent.click(submitButton());

    expect(onSetSeasonStay).toHaveBeenCalledWith({
      fromKey: "2026-12-26",
      untilKey: "2027-01-02",
      minStay: 3,
      maxStay: 14,
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changed the stay rules of 8 days."));
  });

  test("sends an empty stay as nothing to change", () => {
    const onSetSeasonStay = jest.fn().mockResolvedValue(1);
    render(<SeasonStayCard onSetSeasonStay={onSetSeasonStay} />);

    fill({ min: "3" });
    fireEvent.click(submitButton());

    expect(onSetSeasonStay).toHaveBeenCalledWith(expect.objectContaining({ minStay: 3, maxStay: null }));
  });

  test("uses the singular for one day", async () => {
    render(<SeasonStayCard onSetSeasonStay={jest.fn().mockResolvedValue(1)} />);

    fill({ min: "3" });
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changed the stay rules of 1 day."));
  });

  test("shows no count before the save has finished and cannot be sent twice", async () => {
    let finishSave;
    const onSetSeasonStay = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<SeasonStayCard onSetSeasonStay={onSetSeasonStay} />);

    fill({ min: "3" });
    fireEvent.click(submitButton());

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(submitButton()).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Minimum stay (nights)"));
    expect(onSetSeasonStay).toHaveBeenCalledTimes(1);

    finishSave(3);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changed the stay rules of 3 days."));
  });

  test("shows no count when the save failed", async () => {
    const onSetSeasonStay = jest.fn().mockResolvedValue(null);
    render(<SeasonStayCard onSetSeasonStay={onSetSeasonStay} />);

    fill({ min: "3" });
    fireEvent.click(submitButton());

    await onSetSeasonStay.mock.results[0].value;
    await waitFor(() => expect(submitButton()).toBeEnabled());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("drops the count of a save when the host changed a stay meanwhile", async () => {
    let finishSave;
    const onSetSeasonStay = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<SeasonStayCard onSetSeasonStay={onSetSeasonStay} />);

    fill({ min: "3" });
    fireEvent.click(submitButton());
    fill({ min: "4" });
    finishSave(3);

    await waitFor(() => expect(submitButton()).toBeEnabled());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
