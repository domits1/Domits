import GuestEmailRepository from "./guestEmailRepository.js";

const payload = (value) => new TextEncoder().encode(JSON.stringify(value));
const profile = (attributes) => ({
  Payload: payload({ statusCode: 200, body: JSON.stringify([{ Attributes: attributes }]) }),
});

const createRepository = ({ booking = null, response = profile([]) } = {}) => {
  const client = { send: jest.fn(async () => response) };
  const bookings = { getBookingById: jest.fn(async () => booking) };
  return { repository: new GuestEmailRepository({ client, bookings }), client, bookings };
};

describe("GuestEmailRepository", () => {
  test("uses the email on the booking and reads no profile", async () => {
    const { repository, client, bookings } = createRepository({ booking: { guest_email: " sam@example.com " } });

    await expect(repository.getGuestEmail({ guestId: "dbw-1", bookingId: "booking-1" })).resolves.toBe(
      "sam@example.com"
    );
    expect(bookings.getBookingById).toHaveBeenCalledWith("booking-1");
    expect(client.send).not.toHaveBeenCalled();
  });

  test("uses the email on the guest's profile when the booking has none", async () => {
    const { repository, client } = createRepository({
      booking: { guest_email: null },
      response: profile([{ Name: "email", Value: "kim@example.com" }]),
    });

    await expect(repository.getGuestEmail({ guestId: "guest-1", bookingId: "booking-1" })).resolves.toBe(
      "kim@example.com"
    );
    expect(client.send.mock.calls[0][0].input).toEqual({
      FunctionName: "GetUserInfo",
      Payload: JSON.stringify({ UserId: "guest-1" }),
    });
  });

  test.each(["dbw-1", "CHANNEX_GUEST:res-1"])("looks up no profile for %s, who has no account", async (guestId) => {
    const { repository, client } = createRepository();

    await expect(repository.getGuestEmail({ guestId, bookingId: "booking-1" })).resolves.toBeNull();
    expect(client.send).not.toHaveBeenCalled();
  });

  test("throws when the profile cannot be read", async () => {
    const { repository } = createRepository({ response: { FunctionError: "Unhandled" } });

    await expect(repository.getGuestEmail({ guestId: "guest-1", bookingId: null })).rejects.toMatchObject({
      code: "GUEST_EMAIL_LOOKUP_FAILED",
    });
  });
});
