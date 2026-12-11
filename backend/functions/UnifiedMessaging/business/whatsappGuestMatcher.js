import BookingRepository from "../data/bookingRepository.js";
import GuestPhoneRepository from "../data/guestPhoneRepository.js";
import { toInternationalDigits } from "../util/phoneDigits.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const ENDED_STAYS_KEPT_MS = 14 * DAY_MS;
const MAX_STAYS = 50;

const pickStay = (stays, now) =>
  stays.find((stay) => stay.arrivaldate <= now && now <= stay.departuredate) ??
  stays.find((stay) => stay.arrivaldate > now) ??
  stays.at(-1);

export default class WhatsAppGuestMatcher {
  constructor({
    bookings = new BookingRepository(),
    guestPhones = new GuestPhoneRepository(),
    now = () => Date.now(),
  } = {}) {
    this.bookings = bookings;
    this.guestPhones = guestPhones;
    this.now = now;
  }

  async findStay({ hostId, whatsappNumber }) {
    const sender = toInternationalDigits(`+${whatsappNumber}`);
    if (!sender) return null;

    const now = this.now();
    const stays = await this.bookings.findStaysForHost({
      hostId,
      departedAfter: now - ENDED_STAYS_KEPT_MS,
      limit: MAX_STAYS + 1,
    });
    if (stays.length > MAX_STAYS) {
      console.warn("WHATSAPP_GUEST_MATCH_TOO_MANY_STAYS", { hostId });
      return null;
    }

    const profilePhones = await this.readProfilePhones(hostId, stays);
    if (!profilePhones) return null;

    const matches = stays.filter(
      (stay) => stay.guestid && toInternationalDigits(profilePhones.get(stay.guestid)) === sender
    );

    const guestCount = new Set(matches.map((stay) => stay.guestid)).size;
    if (guestCount > 1) console.warn("WHATSAPP_GUEST_MATCH_AMBIGUOUS", { hostId, stays: matches.length });
    if (guestCount !== 1) return null;

    const match = pickStay(matches, now);
    return { bookingId: match.id, guestId: match.guestid, propertyId: match.property_id };
  }

  async readProfilePhones(hostId, stays) {
    const guestIds = [...new Set(stays.map((stay) => stay.guestid).filter(Boolean))];
    const results = await Promise.allSettled(guestIds.map((guestId) => this.guestPhones.getGuestPhone(guestId)));

    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed > 0) {
      console.warn("WHATSAPP_GUEST_MATCH_LOOKUP_FAILED", { hostId, failed });
      return null;
    }

    return new Map(guestIds.map((guestId, index) => [guestId, results[index].value ?? null]));
  }
}
