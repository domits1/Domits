import { LambdaClient } from "@aws-sdk/client-lambda";

import { hasProfile } from "../util/guestProfile.js";
import BookingRepository from "./bookingRepository.js";
import { findAttribute, readUserAttributes } from "./userInfoLambda.js";

const lookupFailed = () =>
  Object.assign(new Error("The guest's email could not be read."), { code: "GUEST_EMAIL_LOOKUP_FAILED" });

export default class GuestEmailRepository {
  constructor({
    client = new LambdaClient({ region: process.env.AWS_REGION || "eu-north-1" }),
    bookings = new BookingRepository(),
  } = {}) {
    this.client = client;
    this.bookings = bookings;
  }

  async getGuestEmail({ guestId, bookingId }) {
    const booking = await this.bookings.getBookingById(bookingId);
    const bookingEmail = booking?.guest_email?.trim();
    if (bookingEmail) return bookingEmail;
    if (!hasProfile(guestId)) return null;

    return findAttribute(await readUserAttributes(this.client, guestId, lookupFailed), "email");
  }
}
