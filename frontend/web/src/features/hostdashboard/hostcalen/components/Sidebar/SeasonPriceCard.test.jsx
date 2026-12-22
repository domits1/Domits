import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import SeasonPriceCard from "./SeasonPriceCard";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

const fill = ({ from, until, price }) => {
  if (from) fireEvent.change(screen.getByLabelText("From"), { target: { value: from } });
  if (until) fireEvent.change(screen.getByLabelText("Until"), { target: { value: until } });
  if (price !== undefined) fireEvent.change(screen.getByLabelText("Price per night"), { target: { value: price } });
};

const submitButton = () => screen.getByRole("button", { name: "Set the price" });

describe("SeasonPriceCard", () => {
  beforeEach(() => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "setTimeout", "clearTimeout"] }).setSystemTime(
      new Date(Date.UTC(2026, 11, 17, 12))
    );
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("cannot be sent until there is a price", () => {
    render(<SeasonPriceCard onSetSeasonPrice={jest.fn()} />);

    expect(submitButton()).toBeDisabled();

    fill({ price: "150" });

    expect(submitButton()).toBeEnabled();
  });

  test("cannot be sent with a price below the minimum", () => {
    render(<SeasonPriceCard onSetSeasonPrice={jest.fn()} />);

    fill({ price: "1" });

    expect(submitButton()).toBeDisabled();
  });

  test("cannot be sent when the season starts in the past or ends before it starts", () => {
    render(<SeasonPriceCard onSetSeasonPrice={jest.fn()} />);
    fill({ price: "150", from: "2026-12-10" });
    expect(submitButton()).toBeDisabled();

    fill({ from: "2026-12-20", until: "2026-12-19" });
    expect(submitButton()).toBeDisabled();
  });

  test("cannot be sent for a season longer than a year", () => {
    render(<SeasonPriceCard onSetSeasonPrice={jest.fn()} />);

    fill({ price: "150", from: "2026-12-20", until: "2028-01-20" });

    expect(submitButton()).toBeDisabled();
  });

  test("sends the season and shows how many days changed after the save", async () => {
    const onSetSeasonPrice = jest.fn().mockResolvedValue(8);
    render(<SeasonPriceCard onSetSeasonPrice={onSetSeasonPrice} />);

    fill({ from: "2026-12-20", until: "2026-12-27", price: "150" });
    fireEvent.click(submitButton());

    expect(onSetSeasonPrice).toHaveBeenCalledWith({
      fromKey: "2026-12-20",
      untilKey: "2026-12-27",
      price: 150,
    });
    expect(onSetSeasonPrice.mock.calls[0][0].fromKey).toMatch(DATE_KEY);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changed the price of 8 days."));
  });

  test("uses the singular for one day", async () => {
    render(<SeasonPriceCard onSetSeasonPrice={jest.fn().mockResolvedValue(1)} />);

    fill({ price: "150" });
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changed the price of 1 day."));
  });

  test("says so when there is nothing to change", async () => {
    render(<SeasonPriceCard onSetSeasonPrice={jest.fn().mockResolvedValue(0)} />);

    fill({ price: "150" });
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("No days to change"));
  });

  test("shows no count before the save has finished and cannot be sent twice", async () => {
    let finishSave;
    const onSetSeasonPrice = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<SeasonPriceCard onSetSeasonPrice={onSetSeasonPrice} />);

    fill({ price: "150" });
    fireEvent.click(submitButton());

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(submitButton()).toBeDisabled();
    fireEvent.submit(screen.getByLabelText("Price per night"));
    expect(onSetSeasonPrice).toHaveBeenCalledTimes(1);

    finishSave(3);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Changed the price of 3 days."));
  });

  test("shows no count when the save failed", async () => {
    const onSetSeasonPrice = jest.fn().mockResolvedValue(null);
    render(<SeasonPriceCard onSetSeasonPrice={onSetSeasonPrice} />);

    fill({ price: "150" });
    fireEvent.click(submitButton());

    await onSetSeasonPrice.mock.results[0].value;
    await waitFor(() => expect(submitButton()).toBeEnabled());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  test("drops the count of a save when the host changed the price meanwhile", async () => {
    let finishSave;
    const onSetSeasonPrice = jest.fn(() => new Promise((resolve) => (finishSave = resolve)));
    render(<SeasonPriceCard onSetSeasonPrice={onSetSeasonPrice} />);

    fill({ price: "150" });
    fireEvent.click(submitButton());
    fill({ price: "160" });
    finishSave(3);

    await waitFor(() => expect(submitButton()).toBeEnabled());
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
