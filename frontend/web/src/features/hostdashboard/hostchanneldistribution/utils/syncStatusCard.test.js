import {
  CALENDAR_PRICING_PATH,
  describeCheck,
  describeConnectedAgo,
  describeProblem,
  describeSyncPill,
  formatDateRange,
  formatSyncTime,
} from "./syncStatusCard";

// The Sync status card (#4294, channex_sync_status_card_design.md). Host text never names the company behind Domits.
const at = (iso) => new Date(iso).getTime();
const NOW = at("2026-12-15T16:00:00");

describe("describeSyncPill", () => {
  test.each([
    ["IN_SYNC", "All in sync", "success"],
    ["SENDING", "Sending changes…", "pending"],
    ["NEEDS_ATTENTION", "Needs attention", "error"],
  ])("%s reads %p in the %s style of the platform cards", (state, label, tone) => {
    expect(describeSyncPill(state)).toEqual({ label, tone });
  });
});

describe("formatSyncTime", () => {
  test("today and yesterday get the time, older days the date", () => {
    expect(formatSyncTime(at("2026-12-15T14:32:00"), NOW)).toBe("Today, 14:32");
    expect(formatSyncTime(at("2026-12-14T09:10:00"), NOW)).toBe("Yesterday, 09:10");
    expect(formatSyncTime(at("2026-12-12T18:00:00"), NOW)).toBe("12 Dec");
  });

  test("nothing sent reads as a dash", () => {
    expect(formatSyncTime(null, NOW)).toBe("–");
  });
});

describe("formatDateRange", () => {
  test("one month is written once, across months both are written", () => {
    expect(formatDateRange(20270103, 20270105)).toBe("3–5 Jan");
    expect(formatDateRange(20270130, 20270202)).toBe("30 Jan – 2 Feb");
    expect(formatDateRange(20270103, 20270103)).toBe("3 Jan");
  });
});

describe("describeProblem", () => {
  const problem = (overrides) => ({
    changeTypes: ["rates"],
    dateFrom: 20270103,
    dateTo: 20270105,
    kind: "NOT_ACCEPTED",
    otaCode: "BookingCom",
    ...overrides,
  });

  test("refused prices name the platform when the backend named it, and link to the price", () => {
    expect(describeProblem(problem())).toEqual({
      text: "Prices for 3–5 Jan were not accepted by Booking.com.",
      link: { label: "Check the price in Calendar and Pricing →", to: CALENDAR_PRICING_PATH },
    });
  });

  test("without a named platform it says your platforms", () => {
    expect(describeProblem(problem({ otaCode: null })).text).toBe(
      "Prices for 3–5 Jan were not accepted by your platforms."
    );
  });

  test("refused availability links to the dates", () => {
    expect(describeProblem(problem({ changeTypes: ["availability"] }))).toEqual({
      text: "Availability for 3–5 Jan was not accepted by Booking.com.",
      link: { label: "Check these dates in Calendar and Pricing →", to: CALENDAR_PRICING_PATH },
    });
  });

  // One save can change both; the price is what the host fixes first.
  test("a refused save of price and availability is told as prices", () => {
    expect(describeProblem(problem({ changeTypes: ["availability", "rates"] })).text).toMatch(/^Prices for/);
  });

  test("a change that could not be sent asks nothing of the host", () => {
    expect(describeProblem(problem({ kind: "NOT_SENT" }))).toEqual({
      text: "Changes for 3–5 Jan could not be sent yet. Our team has been notified; you don't need to do anything.",
      link: null,
    });
  });
});

describe("describeCheck", () => {
  test.each([
    ["DONE", "Prices sent", { label: "Prices sent", tone: "done" }],
    ["SENDING", "Prices sent", { label: "Prices sending…", tone: "pending" }],
    ["FAILED", "Prices sent", { label: "Prices not sent yet", tone: "failed" }],
  ])("%s for prices", (check, _, expected) => {
    expect(describeCheck("prices", check)).toEqual(expected);
  });

  test("imported bookings: refused and Vrbo say what happens next", () => {
    expect(describeCheck("bookings", "DONE")).toEqual({ label: "Existing bookings imported", tone: "done" });
    expect(describeCheck("bookings", "REFUSED")).toEqual({
      label: "Existing bookings not imported yet. Our team has been notified.",
      tone: "failed",
    });
    expect(describeCheck("bookings", "ADD_YOURSELF", undefined, "Vrbo")).toEqual({
      label: "Add your existing Vrbo bookings yourself",
      tone: "info",
    });
  });

  // #4322: Agoda and Hopper Homes have no booking import either, so the check names the platform that was connected.
  test.each(["Agoda", "Hopper Homes"])("tells the host to add their existing %s bookings", (platformName) => {
    expect(describeCheck("bookings", "ADD_YOURSELF", undefined, platformName).label).toBe(
      `Add your existing ${platformName} bookings yourself`
    );
  });
});

describe("describeConnectedAgo", () => {
  test("says when the platform was connected", () => {
    expect(describeConnectedAgo("Airbnb", at("2026-12-15T10:00:00"), NOW)).toBe("Airbnb, connected today");
    expect(describeConnectedAgo("Airbnb", at("2026-12-14T10:00:00"), NOW)).toBe("Airbnb, connected yesterday");
    expect(describeConnectedAgo("Airbnb", at("2026-12-13T10:00:00"), NOW)).toBe("Airbnb, connected 2 days ago");
  });
});
