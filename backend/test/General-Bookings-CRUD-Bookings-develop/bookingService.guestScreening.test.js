const originalTestEnv = process.env.TEST;
const hadTestEnv = Object.hasOwn(process.env, "TEST");
process.env.TEST = "true";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const BookingService = require("../../functions/General-Bookings-CRUD-Bookings-develop/business/bookingService.js").default;

const RESERVATIONS = { statusCode: 200, response: [] };
const WITH_SCREENING = { statusCode: 200, response: ["with screening"] };

const build = () => {
  const reservationRepository = {
    readByHostId: jest.fn(async () => RESERVATIONS),
    readByHostIdSingleProperty: jest.fn(async () => RESERVATIONS),
    readByGuestId: jest.fn(async () => RESERVATIONS),
  };
  const guestScreeningService = { addToReservations: jest.fn(async () => WITH_SCREENING) };
  const service = new BookingService({
    reservationRepository,
    guestScreeningService,
    authManager: { authenticateUser: jest.fn(async () => ({ sub: "user-1" })) },
  });
  service.verifyQueryDataTypes = jest.fn();
  return { service, reservationRepository, guestScreeningService };
};

const read = (service, readType) => service.read({ Authorization: "token", event: { readType } });

afterAll(() => {
  if (hadTestEnv) {
    process.env.TEST = originalTestEnv;
  } else {
    delete process.env.TEST;
  }
});

describe("who gets the Truvi result of a booking", () => {
  test("the host gets it with their own reservations", async () => {
    const { service, reservationRepository, guestScreeningService } = build();

    expect(await read(service, "hostId")).toBe(WITH_SCREENING);
    expect(reservationRepository.readByHostId).toHaveBeenCalledWith("user-1");
    expect(guestScreeningService.addToReservations).toHaveBeenCalledWith(RESERVATIONS);
  });

  test("the guest never gets it", async () => {
    const { service, guestScreeningService } = build();

    expect(await read(service, "guest")).toBe(RESERVATIONS);
    expect(guestScreeningService.addToReservations).not.toHaveBeenCalled();
  });
});
