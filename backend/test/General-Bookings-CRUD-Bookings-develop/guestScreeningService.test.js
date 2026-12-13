jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { GuestScreeningService } = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/guestScreeningService.js");

const NOW = Date.UTC(2026, 11, 8, 12);
const TOMORROW = Date.UTC(2026, 11, 9);

const reservations = () => ({
  statusCode: 200,
  response: [
    {
      id: "property-1",
      title: "Villa One",
      rules: [],
      res: {
        response: [
          { id: "booking-1", status: "Paid", arrivaldate: TOMORROW, guestname: "Anna" },
          { id: "booking-2", status: "Paid", arrivaldate: TOMORROW, guestname: "Bram" },
        ],
      },
    },
    { id: "property-2", title: "Villa Two", rules: [], res: { response: [{ id: "booking-3", status: "Inquiry", arrivaldate: TOMORROW }] } },
  ],
});

const build = ({ rows = [], visible = "true", failure } = {}) => {
  const repository = {
    listByPropertyIds: jest.fn(async () => {
      if (failure) throw failure;
      return rows;
    }),
  };
  const logger = { error: jest.fn() };
  const service = new GuestScreeningService({ repository, env: { GUEST_SCREENING_VISIBLE: visible }, logger });
  return { service, repository, logger };
};

describe("adding the Truvi result to the reservations of a host", () => {
  test("every booking gets its own result and keeps its other fields", async () => {
    const { service, repository } = build({
      rows: [{ bookingId: "booking-1", status: "FLAGGED", flaggedReason: "Invalid Email" }],
    });

    const result = await service.addToReservations(reservations(), NOW);

    expect(repository.listByPropertyIds).toHaveBeenCalledWith(["property-1", "property-2"]);
    const expected = reservations();
    expected.response[0].res.response[0].guestScreening = { status: "FLAGGED", reason: "Invalid Email" };
    expected.response[0].res.response[1].guestScreening = { status: "PENDING", reason: null };
    expected.response[1].res.response[0].guestScreening = null;
    expect(result).toEqual(expected);
  });

  test.each([["false"], [""], [undefined]])("does nothing and reads nothing while GUEST_SCREENING_VISIBLE is %p", async (visible) => {
    const { repository } = build();
    const service = new GuestScreeningService({ repository, env: { GUEST_SCREENING_VISIBLE: visible } });

    expect(await service.addToReservations(reservations(), NOW)).toEqual(reservations());
    expect(repository.listByPropertyIds).not.toHaveBeenCalled();
  });

  test("the host still gets the reservations when the Truvi results cannot be read", async () => {
    const { service, logger } = build({ failure: new Error("permission denied for table guest_risk_assessment") });

    expect(await service.addToReservations(reservations(), NOW)).toEqual(reservations());
    expect(logger.error).toHaveBeenCalledWith(
      JSON.stringify({ event: "GUEST_SCREENING_READ_FAILED", message: "permission denied for table guest_risk_assessment" })
    );
  });
});
