import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import SyncStatusCard from "./SyncStatusCard";

// The Sync status card (#4294, channex_sync_status_card_design.md): one card for the listing in the picker.
const NOW = new Date("2026-12-15T16:00:00").getTime();
const syncStatus = (overrides = {}) => ({
  state: "IN_SYNC",
  lastSentAt: new Date("2026-12-15T14:32:00").getTime(),
  waitingCount: 0,
  upcomingBookingCount: 3,
  platforms: [
    { otaCode: "BookingCom", upcomingBookingCount: 2, lastReceivedAt: new Date("2026-12-12T10:00:00").getTime() },
    { otaCode: "Airbnb", upcomingBookingCount: 1, lastReceivedAt: null },
  ],
  problems: [],
  problemCount: 0,
  postConnect: [],
  ...overrides,
});
const show = (listing) =>
  render(<SyncStatusCard listing={{ title: "Canal House", ...listing }} now={NOW} />, { wrapper: MemoryRouter });

describe("SyncStatusCard", () => {
  test.each([
    ["IN_SYNC", "All in sync", "chdist-badge--success"],
    ["SENDING", "Sending changes…", "chdist-badge--pending"],
    ["NEEDS_ATTENTION", "Needs attention", "chdist-badge--error"],
  ])("%s shows the pill %p, announced when it changes", (state, label, badgeClass) => {
    show({ syncStatus: syncStatus({ state }) });

    const pill = screen.getByText(label);
    expect(pill).toHaveClass("chdist-badge", badgeClass);
    expect(pill.closest("output")).not.toBeNull();
  });

  test("shows when a change was last sent, what waits and the upcoming bookings", () => {
    show({ syncStatus: syncStatus({ waitingCount: 4 }) });

    expect(screen.getByRole("heading", { name: "Sync status" })).toBeInTheDocument();
    expect(screen.getByText("How your prices, availability and bookings are flowing for Canal House.")).toBeInTheDocument();
    expect(screen.getByText("Last sent to your platforms").nextSibling).toHaveTextContent("Today, 14:32");
    expect(screen.getByText("Changes waiting").nextSibling).toHaveTextContent("4");
    expect(screen.getByText("Upcoming bookings").nextSibling).toHaveTextContent("3");
  });

  test("nothing waiting reads None, and nothing sent in 30 days says so", () => {
    show({ syncStatus: syncStatus({ lastSentAt: null }) });

    expect(screen.getByText("Changes waiting").nextSibling).toHaveTextContent("None");
    expect(screen.getByText("Last sent to your platforms").nextSibling).toHaveTextContent(
      "No changes in the last 30 days"
    );
  });

  test("the bookings per platform are a real table, with a row for every platform a host can connect", () => {
    show({ syncStatus: syncStatus() });

    const table = screen.getByRole("table", { name: "Bookings per platform" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual([
      "Platform",
      "Upcoming",
      "Last received",
    ]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((row) => within(row).getAllByRole("cell").map((cell) => cell.textContent))).toEqual([
      ["Booking.com", "2", "12 Dec"],
      ["Airbnb", "1", "–"],
      ["Vrbo", "–", "Not connected"],
      ["Expedia", "–", "Not connected"],
      ["Agoda", "–", "Not connected"],
      ["Trip.com", "–", "Not connected"],
      ["Hopper Homes", "–", "Not connected"],
    ]);
  });

  test("problems are listed with their fix link and counted in a heading", () => {
    show({
      syncStatus: syncStatus({
        state: "NEEDS_ATTENTION",
        problemCount: 7,
        problems: [
          { changeTypes: ["rates"], dateFrom: 20270103, dateTo: 20270105, kind: "NOT_ACCEPTED", otaCode: null, at: NOW },
        ],
      }),
    });

    expect(screen.getByRole("heading", { name: "Needs attention (7)" })).toBeInTheDocument();
    expect(screen.getByText("Prices for 3–5 Jan were not accepted by your platforms.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Check the price in Calendar and Pricing →" })).toHaveAttribute(
      "href",
      "/hostdashboard/calendar-pricing"
    );
    expect(screen.getByText("And 6 more. Fix these first; the list updates after Refresh.")).toBeInTheDocument();
  });

  test("no problems, no problems block", () => {
    show({ syncStatus: syncStatus() });

    expect(screen.queryByRole("heading", { name: /Needs attention/ })).toBeNull();
  });

  test("a platform connected this week shows its first checks", () => {
    show({
      syncStatus: syncStatus({
        postConnect: [
          {
            otaCode: "Vrbo",
            connectedAt: new Date("2026-12-13T10:00:00").getTime(),
            pricesSent: "DONE",
            availabilitySent: "SENDING",
            bookingsImported: "ADD_YOURSELF",
          },
        ],
      }),
    });

    const checks = screen.getByRole("list", { name: "Vrbo, connected 2 days ago" });
    expect(within(checks).getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Prices sent",
      "Availability sending…",
      "Add your existing Vrbo bookings yourself",
    ]);
    expect(screen.getByText("Shown for the first 7 days after a platform is connected.")).toBeInTheDocument();
  });

  test("names the platform that was connected in the add-yourself check, not always Vrbo", () => {
    show({
      syncStatus: syncStatus({
        postConnect: [
          {
            otaCode: "Agoda",
            connectedAt: new Date("2026-12-13T10:00:00").getTime(),
            pricesSent: "DONE",
            availabilitySent: "DONE",
            bookingsImported: "ADD_YOURSELF",
          },
        ],
      }),
    });

    expect(screen.getByText("Add your existing Agoda bookings yourself")).toBeInTheDocument();
  });

  test("a sync status that could not be read tells the host to refresh", () => {
    show({ syncStatusUnavailable: true });

    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't load the sync status. Use Refresh to try again.");
    expect(screen.queryByRole("table")).toBeNull();
  });

  // Until the backend sends it, the card stays away instead of showing empty numbers.
  test("a listing without sync status shows no card", () => {
    const { container } = show({});

    expect(container).toBeEmptyDOMElement();
  });
});
