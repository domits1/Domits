import { bookingAvailabilityChange } from "../.shared/channelManagement/utils/channexBookingChange.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";
import { isSiteCheckoutEnabled } from "../util/siteCheckout.js";

const RECONCILE_BATCH_SIZE = 50;

const isPaid = (session) => session?.status === "complete" && session?.payment_status === "paid";
const isExpired = (session) => session?.status === "expired";

const paymentIntentIdOf = (session) =>
  typeof session?.payment_intent === "string" ? session.payment_intent : session?.payment_intent?.id || null;

const belongsTo = (session, booking) =>
  session?.metadata?.bookingId === booking.id &&
  Number(session?.amount_total) === Number(booking.total_price_minor) &&
  String(session?.currency || "").toLowerCase() === "eur";

export default class SiteCheckoutReconcileService {
  constructor({
    reservationRepository,
    siteCheckoutRepository,
    notifier,
    clock = Date.now,
    batchSize = RECONCILE_BATCH_SIZE,
  }) {
    this.reservationRepository = reservationRepository;
    this.siteCheckoutRepository = siteCheckoutRepository;
    this.notifier = notifier;
    this.clock = clock;
    this.batchSize = batchSize;
  }

  async run() {
    const summary = { enabled: isSiteCheckoutEnabled(), checked: 0, paid: 0, expired: 0, skipped: 0, errors: 0 };
    if (!summary.enabled) return summary;

    const bookings = await this.reservationRepository.listOpenSiteCheckouts(this.batchSize);
    if (bookings.length >= this.batchSize) {
      console.warn("Website checkout: the run was full; later bookings wait for the next run.", {
        batchSize: this.batchSize,
      });
    }
    for (const booking of bookings) {
      summary.checked += 1;
      try {
        summary[await this.reconcile(booking)] += 1;
      } catch (error) {
        summary.errors += 1;
        console.error("Website checkout: a booking could not be reconciled.", {
          bookingId: booking.id,
          message: error?.message,
        });
      }
    }
    return summary;
  }

  async reconcile(booking) {
    const stored = await this.siteCheckoutRepository.retrieveSession(booking.paymentid);
    if (stored?.metadata?.bookingId !== booking.id) return this.mismatch(booking, stored);
    const session = await this.closeIfTimeIsUp(booking, stored);
    if (isPaid(session)) return this.markPaid(booking, session);
    if (isExpired(session)) return this.markExpired(booking);
    return "skipped";
  }

  isOverdue(session) {
    return session?.status === "open" && Number(session.expires_at) * 1000 <= this.clock();
  }

  async closeIfTimeIsUp(booking, session) {
    if (!this.isOverdue(session)) return session;
    try {
      return await this.siteCheckoutRepository.expireSession(session.id);
    } catch (error) {
      const reread = await this.siteCheckoutRepository.retrieveSession(booking.paymentid);
      if (this.isOverdue(reread)) throw error;
      return reread;
    }
  }

  mismatch(booking, session) {
    console.error("Website checkout: the Stripe session does not match its booking.", {
      bookingId: booking.id,
      sessionId: session?.id,
    });
    return "skipped";
  }

  async markPaid(booking, session) {
    const paymentIntentId = paymentIntentIdOf(session);
    if (!paymentIntentId || !belongsTo(session, booking)) return this.mismatch(booking, session);
    const newlyPaid = await this.reservationRepository.markSiteCheckoutPaid({
      bookingId: booking.id,
      sessionId: booking.paymentid,
      paymentIntentId,
    });
    if (!newlyPaid) return "skipped";
    await this.notify("paid", booking);
    return "paid";
  }

  async markExpired(booking) {
    const channexChange = bookingAvailabilityChange(booking.property_id, ARI_CHANGE_SOURCE.BOOKING, {
      arrivalMs: Number(booking.arrivaldate),
      departureMs: Number(booking.departuredate),
    });
    const failed = await this.reservationRepository.failSiteCheckout({
      bookingId: booking.id,
      sessionId: booking.paymentid,
      channexChange,
    });
    if (!failed) return "skipped";
    await this.notify("expired", booking);
    return "expired";
  }

  async notify(email, booking) {
    try {
      await this.notifier[email](booking);
    } catch (error) {
      console.error("Website checkout: an email could not be sent.", {
        bookingId: booking.id,
        email,
        message: error?.message,
      });
    }
  }
}
