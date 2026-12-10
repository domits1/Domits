import { requestReceivedEmail } from "../../functions/General-Bookings-CRUD-Bookings-develop/business/guestEmails.js";

const REQUEST = {
  siteName: "Kahani Paradise",
  propertyName: "Al Monumento",
  city: "Modica",
  country: "Italy",
  photoUrl: "https://accommodation.s3.eu-north-1.amazonaws.com/images/p1/web.jpg",
  propertyUrl: "https://kahani.example/properties/al-monumento",
  guestName: "John Smith",
  checkIn: "2027-01-11",
  checkOut: "2027-01-18",
  checkInFrom: "09:00:00",
  checkOutFrom: "08:00:00",
  guests: 2,
  priceBreakdown: { currency: "EUR", nightlyBaseTotal: 245000, cleaningFee: 0, total: 245000 },
  total: 245000,
  publicBookingRef: "DBW-RHCUYHUAUX",
};

describe("request received email", () => {
  test("tells the guest what they asked for, what it costs and what happens next", () => {
    const email = requestReceivedEmail(REQUEST);

    expect(email.subject).toBe("Your request for Al Monumento has been sent");
    expect(email.text).toBe(`Hello John,

Thank you for your request for Al Monumento in Modica, Italy. The host will check it and get back to you. You have not paid anything yet.

Arrival: Monday 11 January 2027, from 09:00
Departure: Monday 18 January 2027, by 08:00
Guests: 2 guests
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
Kahani Paradise · booked through the host's own website, powered by Domits`);
  });

  test("builds the same content as HTML with the photo and a button to the property page", () => {
    const { html } = requestReceivedEmail(REQUEST);

    expect(html).toMatch(/^<!DOCTYPE html>/);
    expect(html).toContain('<img src="https://accommodation.s3.eu-north-1.amazonaws.com/images/p1/web.jpg"');
    expect(html).toContain('alt="Al Monumento"');
    expect(html).toContain('href="https://kahani.example/properties/al-monumento"');
    expect(html).toContain("Monday 11 January 2027, from 09:00");
    expect(html).toContain("€350.00 × 7 nights");
    expect(html).toContain("DBW-RHCUYHUAUX");
    expect(html).toContain("Request received");
    expect(html).not.toMatch(/<style|class=/);
  });

  test("escapes every value that comes from the host or the guest", () => {
    const email = requestReceivedEmail({
      ...REQUEST,
      siteName: "<b>Villa</b>",
      propertyName: 'The "Loft" & <script>alert(1)</script>',
      city: "<i>Modica</i>",
      guestName: "<img src=x onerror=alert(1)>",
      publicBookingRef: "DBW-<x>",
    });

    expect(email.html).not.toMatch(/<script|<img src=x|<b>Villa|<i>Modica|DBW-<x>/);
    expect(email.html).toContain("The &quot;Loft&quot; &amp; &lt;script&gt;alert(1)&lt;/script&gt;");
    expect(email.html).toContain("Hello &lt;img,");
    expect(email.subject).toBe('Your request for The "Loft" & <script>alert(1)</script> has been sent');
  });

  test("keeps the subject on one line", () => {
    expect(requestReceivedEmail({ ...REQUEST, propertyName: "Al\r\nMonumento" }).subject).toBe(
      "Your request for Al Monumento has been sent"
    );
  });

  test("leaves out what it does not know and never links to anything but https", () => {
    const email = requestReceivedEmail({
      ...REQUEST,
      siteName: null,
      city: null,
      country: null,
      photoUrl: "http://images.example/a.jpg",
      propertyUrl: "javascript:alert(1)",
      checkInFrom: null,
      checkOutFrom: "",
      guests: 1,
      priceBreakdown: null,
    });

    expect(email.html).not.toMatch(/<img|href=|javascript|from \d|by \d|Cleaning fee/);
    expect(email.text).toContain("Thank you for your request for Al Monumento. The host");
    expect(email.text).toContain("Arrival: Monday 11 January 2027\n");
    expect(email.text).toContain("Guests: 1 guest\n");
    expect(email.text).toContain("Total: €2,450.00");
    expect(email.text).not.toMatch(/View the property|Cleaning fee|nights/);
    expect(email.text).toContain("Al Monumento · booked through the host's own website, powered by Domits");
  });

  test("shows the nights total without a price per night when the nights cost different amounts", () => {
    const email = requestReceivedEmail({
      ...REQUEST,
      priceBreakdown: { ...REQUEST.priceBreakdown, nightlyBaseTotal: 245001, cleaningFee: 6000 },
      total: 251001,
    });

    expect(email.text).toContain("7 nights: €2,450.01\nCleaning fee: €60.00\nTotal: €2,510.01");
  });
});
