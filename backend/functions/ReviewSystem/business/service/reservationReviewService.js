import { randomUUID } from "node:crypto";
import { REVIEWABLE_BOOKING_STATUSES } from "../../util/verifiedStay.js";
import { MAX_REVIEW_REQUEST_ATTEMPTS } from "../../util/constant/reviewRequest.js";

export const RESERVATION_REVIEW_TYPE = "GUEST_TO_PLATFORM";
export const REVIEW_INVITATION_DELAY_MS = 3 * 60 * 60 * 1000;
export const reservationReviewEligible = booking => Boolean(booking &&
  REVIEWABLE_BOOKING_STATUSES.includes(String(booking.status).trim().toLowerCase()) &&
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(booking.guestid) &&
  ["hostid", "property_id"].every(key => typeof booking[key] === "string" && booking[key].trim()) &&
  booking.guestid !== booking.hostid);

export class ReservationReviewService {
  constructor({ repository, notifier, now = Date.now }) {
    Object.assign(this, { repository, notifier, now });
  }

  async process(context) {
    // The durable payment outbox is written in the successful confirmation transaction.
    for (const event of await this.repository.findReservationReviewEvents(this.now())) {
      if (context?.getRemainingTimeInMillis?.() < 30000) return;
      const booking = await this.repository.findBookingById(event.bookingId);
      if (!reservationReviewEligible(booking)) continue;
      if (await this.repository.findReviewByBookingTypeAndReviewer({ booking_id: booking.id,
        reviewer_user_id: booking.guestid, review_type: RESERVATION_REVIEW_TYPE })) continue;
      const confirmedAt = Number(event.occurredAt);
      if (!Number.isSafeInteger(confirmedAt) || confirmedAt <= 0 || confirmedAt > this.now()) continue;
      await this.repository.scheduleReservationReview({ id: randomUUID(), bookingId: booking.id,
        guestId: booking.guestid, hostId: booking.hostid, propertyId: booking.property_id,
        reviewType: RESERVATION_REVIEW_TYPE, status: "OPEN", requestedAt: confirmedAt,
        nextSendAt: confirmedAt + REVIEW_INVITATION_DELAY_MS,
        expiresAt: confirmedAt + 30 * 86400000, createdAt: this.now(), updatedAt: this.now(), sendCount: 0 });
    }
    for (const request of await this.repository.findDueReservationReviews(this.now())) {
      if (context?.getRemainingTimeInMillis?.() < 30000) return;
      if (request.nextSendAt > this.now() || !await this.repository.claimReservationReview(request, this.now())) continue;
      let status = "CANCELLED", deliveryStarted = false;
      try {
        const booking = await this.repository.findBookingById(request.bookingId);
        if (reservationReviewEligible(booking) && booking.guestid === request.guestId &&
            booking.hostid === request.hostId && booking.property_id === request.propertyId &&
            !await this.repository.findReviewByBookingTypeAndReviewer({ booking_id: booking.id,
              reviewer_user_id: request.guestId, review_type: RESERVATION_REVIEW_TYPE })) {
          if (context?.getRemainingTimeInMillis?.() < 25000) throw new Error("Insufficient time budget");
          deliveryStarted = true;
          await this.notifier.send(booking, undefined, RESERVATION_REVIEW_TYPE);
          status = "SENT";
        }
      } catch (error) {
        status = (!deliveryStarted || error.safeToRetry === true) && error.terminal !== true &&
          (request.sendCount ?? 0) + 1 < MAX_REVIEW_REQUEST_ATTEMPTS ? "OPEN" : "FAILED";
        console.error(JSON.stringify({ event: "RESERVATION_REVIEW_DELIVERY_FAILED", requestId: request.id,
          status, requiresReconciliation: deliveryStarted && error.safeToRetry !== true && error.terminal !== true }));
      }
      await this.repository.finishReviewRequest(request.id, status, this.now());
    }
  }
}
