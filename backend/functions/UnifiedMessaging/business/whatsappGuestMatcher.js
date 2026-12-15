import BookingRepository from "../data/bookingRepository.js";
import GuestPhoneRepository from "../data/guestPhoneRepository.js";
import { toInternationalDigits } from "../util/phoneDigits.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const ENDED_STAYS_KEPT_MS = 14 * DAY_MS;
const MAX_STAYS = 50;
const PROFILES_AT_ONCE = 10;
const GUEST_WITHOUT_PROFILE = /^(?:dbw-|[A-Z]+_GUEST:)/;

const hasProfile = (guestId) => Boolean(guestId) && !GUEST_WITHOUT_PROFILE.test(guestId);

const endOf = (stay) => stay.checked_out_at ?? stay.departuredate;

const latestEnded = (stays) => stays.reduce((latest, stay) => (endOf(stay) > endOf(latest) ? stay : latest));

const pickStay = (stays, at) =>
  stays.find((stay) => stay.arrivaldate <= at && at <= endOf(stay)) ??
  stays.find((stay) => stay.arrivaldate > at) ??
  latestEnded(stays);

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

  async findStay({ hostId, whatsappNumber, sentAt }) {
    const sender = toInternationalDigits(`+${whatsappNumber}`);
    if (!sender) return null;

    const at = sentAt ?? this.now();
    const stays = await this.bookings.findStaysForHost({
      hostId,
      departedAfter: at - ENDED_STAYS_KEPT_MS,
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

    const match = pickStay(matches, at);
    return { bookingId: match.id, guestId: match.guestid, propertyId: match.property_id };
  }

  async readProfilePhones(hostId, stays) {
    const guestIds = [...new Set(stays.map((stay) => stay.guestid).filter(hasProfile))];
    const phones = new Map();

    for (let start = 0; start < guestIds.length; start += PROFILES_AT_ONCE) {
      const batch = guestIds.slice(start, start + PROFILES_AT_ONCE);
      const results = await Promise.allSettled(batch.map((guestId) => this.guestPhones.getGuestPhone(guestId)));

      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length > 0) {
        const reasons = [...new Set(failures.map(({ reason }) => reason?.code || reason?.name || "UNKNOWN"))];
        console.warn("WHATSAPP_GUEST_MATCH_LOOKUP_FAILED", { hostId, failed: failures.length, reasons });
        return null;
      }

      batch.forEach((guestId, index) => phones.set(guestId, results[index].value ?? null));
    }

    return phones;
  }
}
