import {
  CHECK,
  PROBLEM_KIND,
  SYNC_STATE,
  buildSyncStatus,
} from "../../.shared/channelManagement/utils/listingSyncStatus.js";

// The Sync status card (#4294, design: channex_sync_status_card_design.md): what the host sees for one listing.
const NOW = 1_750_000_000_000;
const DAY = 86_400_000;

const row = ({ status, changeType = "rates", dateFrom = 20270103, dateTo = 20270105, at, reason = null, kind = "CHANGE" }) => ({
  status,
  kind,
  changeTypes: [changeType],
  dateFrom,
  dateTo,
  failureReason: reason,
  updatedAt: at,
});
const failed = (overrides = {}) => row({ status: "FAILED", reason: "CHANNEX_REJECTED", at: NOW - DAY, ...overrides });
const processed = (overrides = {}) => row({ status: "PROCESSED", at: NOW - DAY, ...overrides });
const fullSync = (changeType, status) => row({ status, changeType, kind: "FULL_SYNC", at: NOW - 2 * DAY });

const live = (otaCode) => ({ otaCode, label: "LIVE" });
const channelRow = (otaCode, createdAt, lastErrorCode = null) => ({ otaCode, status: "ACTIVE", createdAt, lastErrorCode });

const build = (overrides = {}) =>
  buildSyncStatus({
    summary: { lastSentAt: NOW - DAY, waitingCount: 0 },
    recentRows: [],
    fullSyncRows: [],
    bookingActivity: {},
    channels: [live("BookingCom")],
    channelRows: [channelRow("BookingCom", NOW - 30 * DAY)],
    now: NOW,
    ...overrides,
  });

describe("status pill", () => {
  test.each([
    ["a problem wins over waiting changes", [failed()], 3, SYNC_STATE.NEEDS_ATTENTION],
    ["waiting changes without a problem", [], 3, SYNC_STATE.SENDING],
    ["nothing waiting and no problem", [], 0, SYNC_STATE.IN_SYNC],
  ])("%s", (_name, recentRows, waitingCount, state) => {
    expect(build({ recentRows, summary: { lastSentAt: NOW, waitingCount } }).state).toBe(state);
  });

  test("passes the last sent time and the waiting count through", () => {
    expect(build({ summary: { lastSentAt: null, waitingCount: 2 } })).toMatchObject({ lastSentAt: null, waitingCount: 2 });
  });
});

describe("problems", () => {
  test("drops a failure a later processed row covers", () => {
    const status = build({
      recentRows: [
        failed({ at: NOW - 2 * DAY }),
        processed({ dateFrom: 20270101, dateTo: 20270110, at: NOW - DAY }),
      ],
    });

    expect(status.problems).toEqual([]);
    expect(status.state).toBe(SYNC_STATE.IN_SYNC);
  });

  test.each([
    ["another change type", processed({ changeType: "availability", at: NOW })],
    ["other dates", processed({ dateFrom: 20270201, dateTo: 20270205, at: NOW })],
    ["an earlier send", processed({ at: NOW - 3 * DAY })],
  ])("keeps a failure when the processed row is %s", (_name, later) => {
    expect(build({ recentRows: [failed({ at: NOW - 2 * DAY }), later] }).problems).toHaveLength(1);
  });

  test("a failure older than 7 days is not a problem", () => {
    expect(build({ recentRows: [failed({ at: NOW - 8 * DAY })] }).problems).toEqual([]);
  });

  test.each([
    ["CHANNEX_WARNING price below min", PROBLEM_KIND.NOT_ACCEPTED],
    ["CHANNEX_REJECTED", PROBLEM_KIND.NOT_ACCEPTED],
    ["MAX_ATTEMPTS_EXCEEDED", PROBLEM_KIND.NOT_SENT],
    ["CHANNEX_UNAUTHORIZED", PROBLEM_KIND.NOT_SENT],
    ["CHANNEX_NOTHING_SENT", PROBLEM_KIND.NOT_SENT],
    ["CHANNEX_SYNC_FAILED", PROBLEM_KIND.NOT_SENT],
  ])("reason %p is %p", (reason, kind) => {
    expect(build({ recentRows: [failed({ reason })] }).problems[0].kind).toBe(kind);
  });

  test("describes the problem with its change type and dates", () => {
    const [problem] = build({ recentRows: [failed({ changeType: "availability", at: NOW - DAY })] }).problems;

    expect(problem).toEqual({
      changeTypes: ["availability"],
      dateFrom: 20270103,
      dateTo: 20270105,
      kind: PROBLEM_KIND.NOT_ACCEPTED,
      at: NOW - DAY,
      otaCode: "BookingCom",
    });
  });

  test("a change of price and availability in one save reports both", () => {
    const both = { ...failed(), changeTypes: ["availability", "rates"] };

    expect(build({ recentRows: [both] }).problems[0].changeTypes).toEqual(["availability", "rates"]);
  });

  test("at most 5 problems, newest first, with the total", () => {
    const recentRows = Array.from({ length: 7 }, (_, index) => failed({ at: NOW - (index + 1) * 3_600_000 }));

    const status = build({ recentRows: recentRows.reverse() });

    expect(status.problems).toHaveLength(5);
    expect(status.problemCount).toBe(7);
    expect(status.problems[0].at).toBe(NOW - 3_600_000);
  });

  test("names the only live platform connected before the failure", () => {
    const status = build({
      recentRows: [failed({ at: NOW - DAY })],
      channelRows: [channelRow("BookingCom", NOW - 5 * DAY)],
    });

    expect(status.problems[0].otaCode).toBe("BookingCom");
  });

  test.each([
    ["the platform was connected after the failure", [live("BookingCom")], [channelRow("BookingCom", NOW - DAY)]],
    [
      "two platforms are live",
      [live("BookingCom"), live("Airbnb")],
      [channelRow("BookingCom", NOW - 9 * DAY), channelRow("Airbnb", NOW - 9 * DAY)],
    ],
    ["the live platform has no Domits row", [live("BookingCom")], []],
  ])("names no platform when %s", (_name, channels, channelRows) => {
    const status = build({ recentRows: [failed({ at: NOW - 2 * DAY })], channels, channelRows });

    expect(status.problems[0].otaCode).toBeNull();
  });
});

describe("post-connect checks", () => {
  test("only for ACTIVE rows created in the last 7 days", () => {
    const status = build({
      channels: [live("BookingCom"), live("Airbnb")],
      channelRows: [channelRow("BookingCom", NOW - 9 * DAY), channelRow("Airbnb", NOW - 2 * DAY)],
    });

    expect(status.postConnect.map((check) => check.otaCode)).toEqual(["Airbnb"]);
    expect(status.postConnect[0].connectedAt).toBe(NOW - 2 * DAY);
  });

  test("a row that is no longer ACTIVE gets no checks", () => {
    const status = build({ channelRows: [{ ...channelRow("BookingCom", NOW - DAY), status: "DISCONNECTED" }] });

    expect(status.postConnect).toEqual([]);
  });

  test.each([
    ["PROCESSED", CHECK.DONE],
    ["PENDING", CHECK.SENDING],
    ["PROCESSING", CHECK.SENDING],
    ["FAILED", CHECK.FAILED],
  ])("the newest full sync row %p makes the check %p", (status, check) => {
    const result = build({
      channelRows: [channelRow("BookingCom", NOW - DAY)],
      fullSyncRows: [fullSync("rates", status), fullSync("restrictions", "PROCESSED"), fullSync("availability", status)],
    });

    expect(result.postConnect[0]).toMatchObject({ pricesSent: check, availabilitySent: check });
  });

  test("prices take the worse of rates and restrictions", () => {
    const result = build({
      channelRows: [channelRow("BookingCom", NOW - DAY)],
      fullSyncRows: [fullSync("rates", "PROCESSED"), fullSync("restrictions", "FAILED")],
    });

    expect(result.postConnect[0].pricesSent).toBe(CHECK.FAILED);
  });

  test("only the newest full sync row of a type counts", () => {
    const result = build({
      channelRows: [channelRow("BookingCom", NOW - DAY)],
      fullSyncRows: [{ ...fullSync("rates", "PROCESSED"), updatedAt: NOW - DAY }, fullSync("rates", "FAILED")],
    });

    expect(result.postConnect[0].pricesSent).toBe(CHECK.DONE);
  });

  test("a cleaned-up full sync counts as sent", () => {
    const result = build({ channelRows: [channelRow("BookingCom", NOW - DAY)], fullSyncRows: [] });

    expect(result.postConnect[0]).toMatchObject({ pricesSent: CHECK.DONE, availabilitySent: CHECK.DONE });
  });

  test.each([
    ["BookingCom", null, CHECK.DONE],
    ["BookingCom", "CHANNEX_IMPORT_REFUSED", CHECK.REFUSED],
    ["Vrbo", null, CHECK.ADD_YOURSELF],
    // #4322: Channex has no import for Agoda and Hopper Homes; Expedia and Trip.com import like Booking.com.
    ["Agoda", null, CHECK.ADD_YOURSELF],
    ["HopperHomes", null, CHECK.ADD_YOURSELF],
    ["Expedia", null, CHECK.DONE],
    ["TripCom", "CHANNEX_IMPORT_REFUSED", CHECK.REFUSED],
  ])("bookings imported for %p with error %p is %p", (otaCode, lastErrorCode, check) => {
    const result = build({ channels: [live(otaCode)], channelRows: [channelRow(otaCode, NOW - DAY, lastErrorCode)] });

    expect(result.postConnect[0].bookingsImported).toBe(check);
  });
});

describe("bookings per platform", () => {
  test("lists each connected platform with its upcoming count and last booking received", () => {
    const status = build({
      channels: [live("BookingCom"), { otaCode: "Airbnb", label: "SYNCING" }, { otaCode: "Vrbo", label: "DISCONNECTED" }],
      bookingActivity: { BookingCom: { upcomingCount: 2, lastReceivedAt: NOW - 3 * DAY } },
    });

    expect(status.platforms).toEqual([
      { otaCode: "BookingCom", upcomingBookingCount: 2, lastReceivedAt: NOW - 3 * DAY },
      { otaCode: "Airbnb", upcomingBookingCount: 0, lastReceivedAt: null },
    ]);
    expect(status.upcomingBookingCount).toBe(2);
  });
});
