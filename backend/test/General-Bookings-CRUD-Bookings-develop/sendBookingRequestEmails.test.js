import { describe, expect, it, jest } from "@jest/globals";
import sendBookingRequestEmails from "../../functions/General-Bookings-CRUD-Bookings-develop/business/sendBookingRequestEmails.js";

const BOOKING_INFO = {
  publicBookingRef: "DBW-ABCDEFGHJK",
  propertyName: "Sea View Loft",
  guestName: "Guest Name",
  guestEmail: "guest@example.com",
  guests: 2,
  checkIn: "2026-10-01",
  checkOut: "2026-10-05",
};

const sentPayloads = (lambdaClient) =>
  lambdaClient.send.mock.calls.map(([command]) => JSON.parse(command.input.Payload).body);

const buildLambdaClient = () => ({ send: jest.fn().mockResolvedValue({}) });

describe("sendBookingRequestEmails", () => {
  it("sends the guest a request confirmation that makes clear the stay is not booked yet", async () => {
    const lambdaClient = buildLambdaClient();

    await sendBookingRequestEmails(
      { hostEmail: "host@example.com", guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO },
      { lambdaClient }
    );

    const [guestEmail] = sentPayloads(lambdaClient);
    expect(guestEmail.toEmail).toBe("guest@example.com");
    expect(guestEmail.subject).toBe("Your request for Sea View Loft has been sent");
    expect(guestEmail.body).toContain("Booking reference: DBW-ABCDEFGHJK");
    expect(guestEmail.body).toContain("Guests: 2 guests");
    expect(guestEmail.body).toContain("Arrival: Thursday 1 October 2026");
    expect(guestEmail.body).toContain("Departure: Monday 5 October 2026");
    expect(guestEmail.body).toContain("You have not paid anything yet.");
    expect(guestEmail.body).not.toMatch(/confirmed!/);
    expect(guestEmail.htmlBody).toContain("DBW-ABCDEFGHJK");
    expect(guestEmail.replyTo).toBe("host@example.com");
    expect(guestEmail).not.toHaveProperty("senderName");
  });

  it("sends the guest email under the site name", async () => {
    const lambdaClient = buildLambdaClient();

    await sendBookingRequestEmails(
      {
        hostEmail: null,
        guestEmail: "guest@example.com",
        bookingInfo: { ...BOOKING_INFO, siteName: "Kahani Paradise" },
      },
      { lambdaClient }
    );

    const [guestEmail] = sentPayloads(lambdaClient);
    expect(guestEmail.senderName).toBe("Kahani Paradise");
    expect(guestEmail).not.toHaveProperty("replyTo");
    expect(guestEmail.htmlBody).toContain("Kahani Paradise");
  });

  it("tells the host who asked, for which dates, and where to accept or decline", async () => {
    const lambdaClient = buildLambdaClient();

    await sendBookingRequestEmails(
      { hostEmail: "host@example.com", guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO },
      { lambdaClient }
    );

    const [, hostEmail] = sentPayloads(lambdaClient);
    expect(hostEmail.toEmail).toBe("host@example.com");
    expect(hostEmail.subject).toBe("New Booking Request");
    expect(hostEmail.body).toContain("direct booking website");
    expect(hostEmail.body).toContain("Guest Name (guest@example.com)");
    expect(hostEmail.body).toContain("Number of guests: 2");
    expect(hostEmail.body).toContain("Arrival date: 2026-10-01");
    expect(hostEmail.body).toContain("Departure date: 2026-10-05");
    expect(hostEmail.body).toContain("accept or decline");
  });

  it("adds the guest's phone and quoted message to the host email only, as plain text", async () => {
    const lambdaClient = buildLambdaClient();
    const hostNote = {
      phone: "+31 6 1234 5678",
      message: "Hi,\n\n<b>Bcc: other@example.com</b>\n- Booking reference: DBW-OTHER",
    };

    await sendBookingRequestEmails(
      { hostEmail: "host@example.com", guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO, hostNote },
      { lambdaClient }
    );
    await sendBookingRequestEmails(
      { hostEmail: null, guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO },
      { lambdaClient }
    );

    const [guestWithNote, hostEmail, guestWithoutNote] = sentPayloads(lambdaClient);
    expect(hostEmail).toEqual({
      toEmail: "host@example.com",
      subject: "New Booking Request",
      body: `Hello,

You have received a new booking request for your property "Sea View Loft" through your direct booking website.

Details:
- Booking reference: DBW-ABCDEFGHJK
- Guest: Guest Name (guest@example.com)
- Phone: +31 6 1234 5678
- Number of guests: 2
- Arrival date: 2026-10-01
- Departure date: 2026-10-05

Message from the guest:
> Hi,
>
> <b>Bcc: other@example.com</b>
> - Booking reference: DBW-OTHER

You can accept or decline this request in your host dashboard.`,
    });
    expect(guestWithNote.body).toBe(guestWithoutNote.body);
    expect(guestWithNote.htmlBody).toBe(guestWithoutNote.htmlBody);
  });

  it("carries no placeholder wording", async () => {
    const lambdaClient = buildLambdaClient();

    await sendBookingRequestEmails(
      { hostEmail: "host@example.com", guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO },
      { lambdaClient }
    );

    for (const payload of sentPayloads(lambdaClient)) {
      expect(`${payload.subject}\n${payload.body}`).not.toMatch(/placeholder/i);
    }
  });

  it("skips the host email when the host address is unknown", async () => {
    const lambdaClient = buildLambdaClient();

    await sendBookingRequestEmails({ hostEmail: null, guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO }, { lambdaClient });

    expect(sentPayloads(lambdaClient).map((payload) => payload.toEmail)).toEqual(["guest@example.com"]);
  });

  it("lets a failed send surface to the caller", async () => {
    const lambdaClient = { send: jest.fn().mockRejectedValue(new Error("mail down")) };

    await expect(
      sendBookingRequestEmails(
        { hostEmail: "host@example.com", guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO },
        { lambdaClient }
      )
    ).rejects.toThrow("mail down");
  });

  it("still sends the host email when the guest email fails, and then reports the failure", async () => {
    const lambdaClient = { send: jest.fn().mockRejectedValueOnce(new Error("guest mail down")).mockResolvedValue({}) };

    await expect(
      sendBookingRequestEmails(
        { hostEmail: "host@example.com", guestEmail: "guest@example.com", bookingInfo: BOOKING_INFO },
        { lambdaClient }
      )
    ).rejects.toThrow("guest mail down");
    expect(sentPayloads(lambdaClient).map((payload) => payload.toEmail)).toEqual([
      "guest@example.com",
      "host@example.com",
    ]);
  });
});
