import SiteCheckoutNotifier, {
  hostCancelledEmail,
  paymentExpiredEmail,
  paymentLinkEmail,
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
  guests: 3,
  public_booking_ref: "DBW-ABCDEFGHJK",
};

const buildNotifier = ({
  send = jest.fn(async () => ({})),
  title = async () => ({ title: "Al Monumento" }),
  host = async () => ({ email: "host@example.test" }),
  details = async () => ({ siteName: "Kahani Paradise", checkInFrom: "15:00:00" }),
} = {}) =>
  new SiteCheckoutNotifier({
    lambdaClient: { send },
    propertyRepository: { getPropertyById: jest.fn(title) },
    hostContact: jest.fn(host),
    guestEmailDetailsRepository: { getDetails: jest.fn(details) },
  });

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

  test.each([
    [{ paid: true, refunded: true }, "The full amount of EUR 2450.00 is refunded"],
    [{ paid: true, refunded: false }, "Domits support arranges the refund of EUR 2450.00"],
    [{ paid: false, refunded: false }, "nothing was charged"],
  ])("tells the guest in plain text that the host cancelled the stay (%o)", (outcome, line) => {
    const email = hostCancelledEmail(booking, { propertyName: "Al Monumento", ...outcome });

    expect(email.toEmail).toBe("guest@example.test");
    expect(email.subject).toBe("Your stay at Al Monumento is cancelled");
    expect(email.body).toContain("The host has cancelled your stay");
    expect(email.body).toContain(line);
    expect(email.body).toContain("DBW-ABCDEFGHJK");
    expect(email).not.toHaveProperty("htmlBody");
  });

  test("sends the cancellation only to the guest", async () => {
    const send = jest.fn(async () => ({}));

    await buildNotifier({ send }).cancelledByHost(booking, { paid: true, refunded: true });

    expect(send).toHaveBeenCalledTimes(1);
  });

  test("sends each email through EmailNotificationService", async () => {
    const lambdaClient = { send: jest.fn(async () => ({})) };
    const notifier = buildNotifier({ send: lambdaClient.send });

    await notifier.paid(booking);

    expect(lambdaClient.send).toHaveBeenCalledTimes(2);
    const [command] = lambdaClient.send.mock.calls[0];
    expect(command.input.FunctionName).toBe("EmailNotificationService");
    expect(JSON.parse(command.input.Payload).body.toEmail).toBe("guest@example.test");
  });

  test("still emails the guest when the property or the host can not be read", async () => {
    const lambdaClient = { send: jest.fn(async () => ({})) };
    const notifier = buildNotifier({
      send: lambdaClient.send,
      title: async () => Promise.reject(new Error("database down")),
      host: async () => Promise.reject(new Error("GetUserInfo failed")),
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
    const notifier = buildNotifier({ send: jest.fn(async () => response) });

    await expect(notifier.expired(booking)).rejects.toThrow("The email could not be sent.");
  });

  test("sends the guest the Stripe payment link with its deadline", () => {
    const email = paymentLinkEmail(booking, {
      propertyName: "Al Monumento",
      url: "https://checkout.stripe.test/c/pay/cs_1",
      expiresAt: "2026-12-09T11:00:00.000Z",
    });

    expect(email.toEmail).toBe("guest@example.test");
    expect(email.subject).toBe("Your request for Al Monumento was accepted: please pay to book");
    expect(email.body).toContain("Pay securely: https://checkout.stripe.test/c/pay/cs_1");
    expect(email.body).toContain("Link valid until 9 December 2026, 11:00 UTC");
    expect(email.body).toContain("Booking reference: DBW-ABCDEFGHJK");
    expect(email.body).toContain("Amount to pay: €2,450.00");
    expect(email.body).toContain("Guests: 3 guests");
    expect(email.htmlBody).toContain('href="https://checkout.stripe.test/c/pay/cs_1"');
    expect(email).not.toHaveProperty("senderName");
    expect(email).not.toHaveProperty("replyTo");
  });

  test("sends the payment link under the site name with the host as reply-to, also when the details fail", async () => {
    const link = { url: "https://checkout.stripe.test/c/pay/cs_1", expiresAt: "2026-12-09T11:00:00.000Z" };
    const sent = (send) => JSON.parse(send.mock.calls[0][0].input.Payload).body;
    const send = jest.fn(async () => ({}));
    await buildNotifier({ send }).paymentLink({ ...booking, site_id: "site-1" }, link);
    const failing = jest.fn(async () => ({}));
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    await buildNotifier({ send: failing, details: async () => Promise.reject(new Error("db down")) }).paymentLink(
      booking,
      link
    );

    expect(sent(send)).toMatchObject({ senderName: "Kahani Paradise", replyTo: "host@example.test" });
    expect(sent(send).body).toContain("Arrival: Monday 10 May 2027, from 15:00");
    expect(sent(failing)).toMatchObject({ toEmail: "guest@example.test", replyTo: "host@example.test" });
    expect(sent(failing)).not.toHaveProperty("senderName");
    expect(log).toHaveBeenCalledWith("Website checkout: the details for an email could not be read.", {
      bookingId: "booking-1",
    });
    log.mockRestore();
  });
});
