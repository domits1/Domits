import {
  paymentLinkGuestEmail,
  requestReceivedEmail,
} from "../../functions/General-Bookings-CRUD-Bookings-develop/business/guestEmails.js";

const STAY = {
  siteName: "Kahani Paradise",
  propertyName: "Al Monumento",
  city: "Modica",
  country: "Italy",
  guestName: "John Smith",
  checkInFrom: "09:00:00",
  checkOutFrom: "08:00:00",
  guests: 2,
  publicBookingRef: "DBW-RHCUYHUAUX",
};
const REQUEST = {
  ...STAY,
  photoUrl: "https://accommodation.s3.eu-north-1.amazonaws.com/images/p1/web.jpg",
  propertyUrl: "https://kahani.example/properties/al-monumento",
  checkIn: "2027-01-11",
  checkOut: "2027-01-18",
  priceBreakdown: { currency: "EUR", nightlyBaseTotal: 245000, cleaningFee: 0, total: 245000 },
  total: 245000,
};
const ACCEPTED = {
  ...STAY,
  checkIn: Date.UTC(2027, 0, 11),
  checkOut: Date.UTC(2027, 0, 18),
  total: "245000",
  currency: "EUR",
  url: "https://checkout.stripe.com/c/pay/cs_1#a&b",
  expiresAt: "2026-12-13T11:30:00.000Z",
};
const STAY_TEXT = `Arrival: Monday 11 January 2027, from 09:00
Departure: Monday 18 January 2027, by 08:00
Guests: 2 guests`;
const SIGNATURE = "Kahani Paradise · booked through the host's own website, powered by Domits";

describe("request received email", () => {
  test("tells the guest what they asked for, what it costs and what happens next", () => {
    const email = requestReceivedEmail(REQUEST);

    expect(email.subject).toBe("Your request for Al Monumento has been sent");
    expect(email.text).toBe(`Hello John,

Thank you for your request for Al Monumento in Modica, Italy. The host will check it and get back to you. You have not paid anything yet.

${STAY_TEXT}
€350.00 × 7 nights: €2,450.00
Cleaning fee: €0.00
Total: €2,450.00
Booking reference: DBW-RHCUYHUAUX

What happens next
1. The host checks your request and accepts or declines it.
2. If accepted, you get an email with a secure link to pay.
3. After payment your stay is confirmed.

View the property: https://kahani.example/properties/al-monumento

Questions? Just reply to this email and the host will answer.
${SIGNATURE}`);
    expect(email.html).toMatch(/^<!DOCTYPE html>/);
    expect(email.html).not.toMatch(/<style|class=/);
    [
      '<img src="https://accommodation.s3.eu-north-1.amazonaws.com/images/p1/web.jpg" alt="Al Monumento"',
      'href="https://kahani.example/properties/al-monumento"',
      "Monday 11 January 2027, from 09:00",
      "€350.00 × 7 nights",
      "Request received",
    ].forEach((part) => expect(email.html).toContain(part));
  });

  test("escapes every value from the host or the guest and keeps the subject on one line", () => {
    const email = requestReceivedEmail({
      ...REQUEST,
      siteName: "<b>Villa</b>",
      propertyName: 'The "Loft" &\r\n<script>alert(1)</script>',
      city: "<i>Modica</i>",
      guestName: "<img src=x onerror=alert(1)>",
      publicBookingRef: "DBW-<x>",
    });

    expect(email.html).not.toMatch(/<script|<img src=x|<b>Villa|<i>Modica|DBW-<x>/);
    expect(email.html).toContain("The &quot;Loft&quot; &amp; &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("Hello &lt;img,");
    expect(email.subject).toBe('Your request for The "Loft" & <script>alert(1)</script> has been sent');
  });

  test("leaves out what it does not know and never links to anything but https", () => {
    const email = requestReceivedEmail({
      ...REQUEST,
      ...{ siteName: null, city: null, country: null, checkInFrom: null, checkOutFrom: "", guests: 1 },
      ...{ photoUrl: "http://images.example/a.jpg", propertyUrl: "javascript:alert(1)", priceBreakdown: null },
    });

    expect(email.html).not.toMatch(/<img|href=|javascript|from \d|by \d|Cleaning fee/);
    expect(email.text).toContain("for Al Monumento. The host");
    expect(email.text).toContain(
      "Arrival: Monday 11 January 2027\nDeparture: Monday 18 January 2027\nGuests: 1 guest\nTotal"
    );
    expect(email.text).not.toMatch(/View the property|nights/);
    expect(email.text).toContain("Al Monumento · booked through");
  });

  test("shows the nights total without a price per night when the nights cost different amounts", () => {
    const priceBreakdown = { ...REQUEST.priceBreakdown, nightlyBaseTotal: 245001, cleaningFee: 6000 };

    expect(requestReceivedEmail({ ...REQUEST, priceBreakdown, total: 251001 }).text).toContain(
      "7 nights: €2,450.01\nCleaning fee: €60.00\nTotal: €2,510.01"
    );
  });
});

describe("request accepted email", () => {
  test("gives the amount, the payment link, how long it is valid and what happens without payment", () => {
    const email = paymentLinkGuestEmail(ACCEPTED);

    expect(email.subject).toBe("Your request for Al Monumento was accepted: please pay to book");
    expect(email.text).toBe(`Hello John,

The host of Al Monumento accepted your request for 11 to 18 January 2027. Pay before the link expires to confirm your stay. Until then the dates are held for you.

Amount to pay: €2,450.00
Pay securely: https://checkout.stripe.com/c/pay/cs_1#a&b
Link valid until 13 December 2026, 11:30 UTC

${STAY_TEXT}
Booking reference: DBW-RHCUYHUAUX

If you do not pay in time, the dates become free again and nothing is charged.
${SIGNATURE}`);
    [
      'href="https://checkout.stripe.com/c/pay/cs_1#a&amp;b"',
      ">Pay securely</a>",
      "Link valid until 13 December 2026, 11:30 UTC",
      "Good news, John. Your stay is almost booked.",
    ].forEach((part) => expect(email.html).toContain(part));
  });

  test.each([
    [Date.UTC(2027, 0, 28), Date.UTC(2027, 1, 4), "28 January to 4 February 2027"],
    [Date.UTC(2026, 11, 28), Date.UTC(2027, 0, 4), "28 December 2026 to 4 January 2027"],
  ])("writes the stay dates in short", (checkIn, checkOut, range) => {
    expect(paymentLinkGuestEmail({ ...ACCEPTED, checkIn, checkOut }).text).toContain(`request for ${range}.`);
  });

  test("escapes the guest name and refuses a payment link that is not https", () => {
    expect(paymentLinkGuestEmail({ ...ACCEPTED, guestName: "<b>Jo</b> Smith" }).html).not.toContain("<b>Jo");
    expect(() => paymentLinkGuestEmail({ ...ACCEPTED, url: "javascript:alert(1)" })).toThrow(
      "The payment link is not a valid https address."
    );
  });
});
