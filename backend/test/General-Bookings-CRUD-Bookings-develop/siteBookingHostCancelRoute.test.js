import ReservationController from "../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js";
import ConflictException from "../../functions/General-Bookings-CRUD-Bookings-develop/util/exception/ConflictException.js";

const controllerWith = (cancel) =>
  new ReservationController({
    bookingService: {},
    paymentService: {},
    siteCheckoutReconcileService: {},
    siteBookingHostCancelService: { cancel },
  });

const cancelThrough = (controller, headers = { Authorization: "token" }) =>
  controller.patch({ headers, body: JSON.stringify({ action: "cancel-website-booking", bookingId: "booking-1" }) });

afterEach(() => jest.restoreAllMocks());

describe("the route that lets a host cancel a website booking", () => {
  test("answers with the cancellation and its refund", async () => {
    const result = { bookingId: "booking-1", status: "Cancelled", refund: { status: "refunded", amountCents: 245000 } };
    const cancel = jest.fn(async () => result);

    const answer = await cancelThrough(controllerWith(cancel));

    expect(cancel).toHaveBeenCalledWith("booking-1", "token");
    expect(answer).toMatchObject({ statusCode: 200, response: result });
  });

  test("passes a refusal on with its status and text", async () => {
    const cancel = jest.fn(async () => {
      throw new ConflictException("This booking is already cancelled.");
    });

    const answer = await cancelThrough(controllerWith(cancel));

    expect(answer).toMatchObject({ statusCode: 409, response: { message: "This booking is already cancelled." } });
  });

  test("answers an unexpected error with a text that says nothing changed, and logs the cause", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const cancel = jest.fn(async () => {
      throw new Error("connection reset by peer");
    });

    const answer = await cancelThrough(controllerWith(cancel));

    expect(answer).toMatchObject({
      statusCode: 500,
      response: { message: "The booking could not be cancelled. Nothing changed; please try again." },
    });
    expect(console.error).toHaveBeenCalledWith("Website booking: a host cancellation failed.", {
      bookingId: "booking-1",
      message: "connection reset by peer",
    });
  });

  test("asks to sign in when the request has no token", async () => {
    const cancel = jest.fn();

    const answer = await cancelThrough(controllerWith(cancel), {});

    expect(answer).toMatchObject({ statusCode: 401, response: { message: "Missing Authorization header." } });
    expect(cancel).not.toHaveBeenCalled();
  });
});
