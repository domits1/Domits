jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { SCREENING_STATUS } = require("../../functions/Truvi-Integration/util/truviMapper.js");
const { RETRY_STATUS } = require("../../functions/Truvi-Integration/data/truviBookingRepository.js");
const { toHostScreening } = require("../../functions/General-Bookings-CRUD-Bookings-develop/util/guestScreeningStatus.js");

const NOW = Date.UTC(2026, 11, 8, 12);
const TOMORROW = Date.UTC(2026, 11, 9);
const YESTERDAY = Date.UTC(2026, 11, 7);

const booking = (overrides = {}) => ({ id: "booking-1", status: "Paid", arrivaldate: TOMORROW, ...overrides });

describe("the Truvi result as the host sees it", () => {
  test("a guest who passed has no reason", () => {
    expect(toHostScreening({ booking: booking(), assessment: { status: "PASSED", flaggedReason: null }, now: NOW })).toEqual({
      status: "PASSED",
      reason: null,
    });
  });

  test.each(["FLAGGED", "FAILED"])("a guest who is %s comes with the reason Truvi gave", (status) => {
    expect(toHostScreening({ booking: booking(), assessment: { status, flaggedReason: "Invalid Email" }, now: NOW })).toEqual({
      status,
      reason: "Invalid Email",
    });
  });

  test("a technical failure is not shown as a failed guest", () => {
    expect(toHostScreening({ booking: booking(), assessment: { status: "ERROR" }, now: NOW })).toEqual({
      status: "UNAVAILABLE",
      reason: null,
    });
  });

  test("a booking Domits could not send is not shown as a failed guest", () => {
    expect(toHostScreening({ booking: booking(), assessment: { status: "SKIPPED" }, now: NOW })).toEqual({
      status: "NOT_SCREENED",
      reason: null,
    });
  });

  test.each([
    ["has no result yet", undefined],
    ["is being tried again", { status: "RETRY" }],
  ])("a paid upcoming booking that %s is pending", (_label, assessment) => {
    expect(toHostScreening({ booking: booking(), assessment, now: NOW })).toEqual({ status: "PENDING", reason: null });
  });

  test("the arrival date may come from the database as text", () => {
    expect(toHostScreening({ booking: booking({ arrivaldate: String(TOMORROW) }), now: NOW })).toEqual({
      status: "PENDING",
      reason: null,
    });
  });

  test("a booking that was still being tried when the guest arrived is not pending forever", () => {
    expect(
      toHostScreening({ booking: booking({ arrivaldate: YESTERDAY }), assessment: { status: "RETRY" }, now: NOW })
    ).toEqual({ status: "UNAVAILABLE", reason: null });
  });

  test.each([
    ["an old stay that was never screened", { arrivaldate: YESTERDAY }, undefined],
    ["a stay that starts right now and was never screened", { arrivaldate: NOW }, undefined],
    ["an unpaid booking", { status: "Awaiting Payment" }, undefined],
    ["a cancelled booking that was being tried again", { status: "Cancelled" }, { status: "RETRY" }],
    ["a verification that was cancelled", { status: "Cancelled" }, { status: "CANCELLED" }],
    ["a verification Truvi would not cancel", { status: "Cancelled" }, { status: "CANCEL_REFUSED" }],
    ["a status Domits does not know", {}, { status: "SOMETHING_NEW" }],
  ])("shows nothing for %s", (_label, overrides, assessment) => {
    expect(toHostScreening({ booking: booking(overrides), assessment, now: NOW })).toBeNull();
  });

  test.each(Object.values(SCREENING_STATUS))("the host sees %s, a result the Truvi run saves", (status) => {
    expect(toHostScreening({ booking: booking(), assessment: { status }, now: NOW })).toEqual({ status, reason: null });
  });

  test("the status the Truvi run saves for another try is pending here", () => {
    expect(toHostScreening({ booking: booking(), assessment: { status: RETRY_STATUS }, now: NOW })).toEqual({
      status: "PENDING",
      reason: null,
    });
  });
});
