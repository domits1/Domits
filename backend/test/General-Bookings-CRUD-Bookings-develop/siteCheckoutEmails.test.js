import SiteCheckoutNotifier, {
  paymentExpiredEmail,
  paymentReceivedEmails,
} from "../../functions/General-Bookings-CRUD-Bookings-develop/business/siteCheckoutEmails.js";

const booking = {
  id: "booking-1",
  property_id: "property-1",
  hostid: "host-1",
  arrivaldate: Date.UTC(2027, 4, 10),
  departuredate: Date.UTC(2027, 4, 17),
  total_price_minor: "245000",
  guest_email: "guest@example.test",
  guestname: "Guest One",
  public_booking_ref: "DBW-ABCDEFGHJK",
};

describe("website checkout emails", () => {
  test("tells the guest and the host that the stay is paid, with reference, dates and total", () => {
    const [guest, host] = paymentReceivedEmails(booking, {
      propertyName: "Al Monumento",
      hostEmail: "host@example.test",
    });

    expect(guest.toEmail).toBe("guest@example.test");
    expect(guest.subject).toBe("Your stay at Al Monumento is booked");
    expect(host.toEmail).toBe("host@example.test");
    for (const email of [guest, host]) {
      expect(email.body).toContain("DBW-ABCDEFGHJK");
      expect(email.body).toContain("2027-05-10");
      expect(email.body).toContain("2027-05-17");
      expect(email.body).toContain("EUR 2450.00");
    }
  });

  test("sends only the guest email when the host has no email address", () => {
    expect(paymentReceivedEmails(booking, { propertyName: "Al Monumento", hostEmail: null })).toHaveLength(1);
  });

  test("tells the guest the link expired, the dates are free again and how to book again", () => {
    const email = paymentExpiredEmail(booking, { propertyName: "Al Monumento" });

    expect(email.toEmail).toBe("guest@example.test");
    expect(email.body).toContain("DBW-ABCDEFGHJK");
    expect(email.body).toContain("send a new request");
  });

  test("sends each email through EmailNotificationService", async () => {
    const lambdaClient = { send: jest.fn(async () => ({})) };
    const notifier = new SiteCheckoutNotifier({
      lambdaClient,
      propertyRepository: { getPropertyById: jest.fn(async () => ({ title: "Al Monumento" })) },
      hostContact: jest.fn(async () => ({ email: "host@example.test" })),
    });

    await notifier.paid(booking);

    expect(lambdaClient.send).toHaveBeenCalledTimes(2);
    const [command] = lambdaClient.send.mock.calls[0];
    expect(command.input.FunctionName).toBe("EmailNotificationService");
    expect(JSON.parse(command.input.Payload).body.toEmail).toBe("guest@example.test");
  });

  test("still emails the guest when the property or the host can not be read", async () => {
    const lambdaClient = { send: jest.fn(async () => ({})) };
    const notifier = new SiteCheckoutNotifier({
      lambdaClient,
      propertyRepository: { getPropertyById: jest.fn(async () => Promise.reject(new Error("database down"))) },
      hostContact: jest.fn(async () => Promise.reject(new Error("GetUserInfo failed"))),
    });
    jest.spyOn(console, "error").mockImplementation(() => undefined);

    await notifier.paid(booking);

    expect(lambdaClient.send).toHaveBeenCalledTimes(1);
    const email = JSON.parse(lambdaClient.send.mock.calls[0][0].input.Payload).body;
    expect(email.toEmail).toBe("guest@example.test");
    expect(email.subject).toBe("Your stay at the property is booked");
    jest.restoreAllMocks();
  });

  test.each([
    ["answers status 500", { Payload: new TextEncoder().encode(JSON.stringify({ statusCode: 500 })) }],
    ["reports a function error", { FunctionError: "Unhandled" }],
  ])("fails when EmailNotificationService %s", async (_, response) => {
    const notifier = new SiteCheckoutNotifier({
      lambdaClient: { send: jest.fn(async () => response) },
      propertyRepository: { getPropertyById: jest.fn(async () => ({ title: "Al Monumento" })) },
      hostContact: jest.fn(async () => ({ email: null })),
    });

    await expect(notifier.expired(booking)).rejects.toThrow("The email could not be sent.");
  });
});
