import React from "react";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import MonthlyComparison from "./MonthlyComparison.jsx";
import { HostKpiAllService } from "../services/HostKpiAllService";

jest.mock("../services/HostKpiAllService", () => ({
  HostKpiAllService: {
    fetchAll: jest.fn(),
    fetchMonthlyTrend: jest.fn(),
  },
}));

// jsdom has no ResizeObserver; recharts' ResponsiveContainer needs one.
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const KPI_ALL = {
  occupancyRate: 40,
  averageDailyRate: 120,
  revenuePerAvailableRoom: 48,
  averageLengthOfStay: 3.5,
};

const emptyMonth = (month) => ({
  month,
  occupancyRate: "0.00",
  averageDailyRate: "0.00",
  revenuePerAvailableRoom: "0.00",
  averageLengthOfStay: { averageLengthOfStay: 0 },
});

const yearOfEmptyMonths = () => ({
  year: new Date().getFullYear(),
  months: Array.from({ length: 12 }, (_, index) => emptyMonth(index + 1)),
});

const MAY_WITH_BOOKINGS = {
  month: 5,
  occupancyRate: "55.00",
  averageDailyRate: "90.00",
  revenuePerAvailableRoom: "50.00",
  averageLengthOfStay: { averageLengthOfStay: 2 },
};

const renderCard = (props = {}) =>
  render(
    <MonthlyComparison
      hostId="host-1"
      kpiAll={KPI_ALL}
      totalRevenue={5000}
      bookedNights={10}
      availableNights={20}
      {...props}
    />
  );

describe("MonthlyComparison", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    HostKpiAllService.fetchMonthlyTrend.mockResolvedValue(yearOfEmptyMonths());
  });

  test("reads the current metric value from the kpiAll prop and loads the year's trend in one request", async () => {
    renderCard();

    expect(screen.getByText("40.0%")).toBeInTheDocument();

    await waitFor(() => expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1));
    expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledWith(new Date().getFullYear());
    expect(HostKpiAllService.fetchAll).not.toHaveBeenCalled();
  });

  test("fetches the trend once and reuses it across tab switches without refetching", async () => {
    renderCard();

    await waitFor(() => expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "ADR" }));
    fireEvent.click(screen.getByRole("button", { name: "RevPAR" }));
    fireEvent.click(screen.getByRole("button", { name: "ALOS" }));

    expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1);
  });

  test("does not refetch the trend when the kpiAll prop changes (a poll update)", async () => {
    const { rerender } = renderCard();

    await waitFor(() => expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: "ADR" }));

    rerender(
      <MonthlyComparison
        hostId="host-1"
        kpiAll={{ ...KPI_ALL, averageDailyRate: 130 }}
        totalRevenue={5200}
        bookedNights={11}
        availableNights={20}
      />
    );

    expect(document.querySelector(".mc-stat-value")).toHaveTextContent("€130");
    expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1);
  });

  test("does not render a last-year line or legend entry", async () => {
    renderCard();

    await waitFor(() => expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1));

    expect(screen.queryByText(/Last Year/i)).not.toBeInTheDocument();
  });

  test("shows 'No data available' for the current value when kpiAll is null", async () => {
    renderCard({ kpiAll: null, totalRevenue: 0, bookedNights: 0, availableNights: 0 });

    expect(screen.getByText("No data available")).toBeInTheDocument();

    await waitFor(() => expect(HostKpiAllService.fetchMonthlyTrend).toHaveBeenCalledTimes(1));
  });

  test("shows the No data overlay when every month of the year is empty", async () => {
    renderCard();

    await waitFor(() => expect(document.querySelector(".mc-chart")).not.toBeNull());

    expect(document.querySelector(".mc-no-data-overlay")).not.toBeNull();
  });

  test("drops the No data overlay once a month has figures, even when the other months are missing from the answer", async () => {
    HostKpiAllService.fetchMonthlyTrend.mockResolvedValue({ year: 2026, months: [MAY_WITH_BOOKINGS] });
    renderCard();

    await waitFor(() => expect(document.querySelector(".mc-chart")).not.toBeNull());

    expect(document.querySelector(".mc-no-data-overlay")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "ALOS" }));

    expect(document.querySelector(".mc-no-data-overlay")).toBeNull();
  });

  test("shows an error instead of an empty chart when the trend request answers null", async () => {
    HostKpiAllService.fetchMonthlyTrend.mockResolvedValue(null);
    renderCard();

    expect(await screen.findByText("Failed to fetch monthly trend")).toBeInTheDocument();
    expect(document.querySelector(".mc-chart")).toBeNull();
  });

  test("shows an error when the trend request throws", async () => {
    HostKpiAllService.fetchMonthlyTrend.mockRejectedValue(new Error("network down"));
    renderCard();

    expect(await screen.findByText("Failed to fetch monthly trend")).toBeInTheDocument();
  });
});
