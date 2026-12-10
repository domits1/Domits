import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import PropertyRepository from "../data/propertyRepository.js";
import getHostContactById from "./getHostContactById.js";

const defaultLambdaClient = new LambdaClient({ region: "eu-north-1" });
const FALLBACK_PROPERTY_NAME = "the property";
const SIGN_OFF = "Kind regards,\nDomits";

const readPayload = (response) =>
  response?.Payload ? JSON.parse(new TextDecoder("utf-8").decode(response.Payload)) : null;

const assertSent = (response) => {
  if (response?.FunctionError || Number(readPayload(response)?.statusCode) >= 400) {
    throw new Error("The email could not be sent.");
  }
};

const isoDate = (ms) => new Date(Number(ms)).toISOString().slice(0, 10);
const euros = (minor) => `EUR ${(Number(minor) / 100).toFixed(2)}`;

const stayDetails = (booking, propertyName) => `- Booking reference: ${booking.public_booking_ref}
- Property: ${propertyName}
- Arrival date: ${isoDate(booking.arrivaldate)}
- Departure date: ${isoDate(booking.departuredate)}
- Total: ${euros(booking.total_price_minor)}`;

export const paymentReceivedEmails = (booking, { propertyName, hostEmail }) => {
  const emails = [
    {
      toEmail: booking.guest_email,
      subject: `Your stay at ${propertyName} is booked`,
      body: `Hello ${booking.guestname},

We received your payment. Your stay at "${propertyName}" is now booked.

${stayDetails(booking, propertyName)}

${SIGN_OFF}`,
    },
  ];
  if (hostEmail) {
    emails.push({
      toEmail: hostEmail,
      subject: `A website booking for ${propertyName} is paid`,
      body: `Hello,

${booking.guestname} paid the booking request from your website. The stay is now booked.

${stayDetails(booking, propertyName)}

${SIGN_OFF}`,
    });
  }
  return emails;
};

const deadline = (expiresAt) => `${new Date(expiresAt).toISOString().slice(0, 16).replace("T", " ")} UTC`;

export const paymentLinkEmail = (booking, { propertyName, url, expiresAt }) => ({
  toEmail: booking.guest_email,
  subject: `Your request for ${propertyName} was accepted: please pay to book`,
  body: `Hello ${booking.guestname},

The host accepted your request for "${propertyName}". Pay before ${deadline(expiresAt)} to book your stay:

${url}

The payment page is Stripe's. If you do not pay in time, the dates are released and nothing is charged.

${stayDetails(booking, propertyName)}

${SIGN_OFF}`,
});

export const paymentExpiredEmail = (booking, { propertyName }) => ({
  toEmail: booking.guest_email,
  subject: `Your payment link for ${propertyName} has expired`,
  body: `Hello ${booking.guestname},

The payment link for your stay at "${propertyName}" was not used in time, so the dates are free again and nothing was charged. If you still want to stay, please send a new request on the website.

${stayDetails(booking, propertyName)}

${SIGN_OFF}`,
});

export default class SiteCheckoutNotifier {
  constructor({
    lambdaClient = defaultLambdaClient,
    propertyRepository = new PropertyRepository(),
    hostContact = getHostContactById,
  } = {}) {
    this.lambdaClient = lambdaClient;
    this.propertyRepository = propertyRepository;
    this.hostContact = hostContact;
  }

  async paid(booking) {
    const [propertyName, hostEmail] = await Promise.all([this.propertyName(booking), this.hostEmail(booking)]);
    await this.send(paymentReceivedEmails(booking, { propertyName, hostEmail }));
  }

  async paymentLink(booking, { url, expiresAt }) {
    await this.send([paymentLinkEmail(booking, { propertyName: await this.propertyName(booking), url, expiresAt })]);
  }

  async expired(booking) {
    await this.send([paymentExpiredEmail(booking, { propertyName: await this.propertyName(booking) })]);
  }

  async propertyName(booking) {
    try {
      const property = await this.propertyRepository.getPropertyById(booking.property_id);
      return String(property?.title || "").trim() || FALLBACK_PROPERTY_NAME;
    } catch (error) {
      console.error("Website checkout: the property name for an email could not be read.", { bookingId: booking.id });
      return FALLBACK_PROPERTY_NAME;
    }
  }

  async hostEmail(booking) {
    try {
      return (await this.hostContact(booking.hostid))?.email || null;
    } catch (error) {
      console.error("Website checkout: the host email address could not be read.", { bookingId: booking.id });
      return null;
    }
  }

  async send(emails) {
    for (const email of emails) {
      assertSent(
        await this.lambdaClient.send(
          new InvokeCommand({ FunctionName: "EmailNotificationService", Payload: JSON.stringify({ body: email }) })
        )
      );
    }
  }
}
