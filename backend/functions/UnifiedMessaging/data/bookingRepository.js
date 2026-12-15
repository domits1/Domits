import Database from "../.shared/integrations/ORM/index.js";
import { Booking } from "database/models/Booking";
import { Property } from "database/models/Property";

const GUEST_NAME_CHUNK_SIZE = 100;
const CLOSED_BOOKING_STATUSES = ["Cancelled", "Canceled", "Declined", "Failed", "Expired"];

const normalizeBooking = (booking) => {
  if (!booking) return null;

  return {
    ...booking,
    id: booking.id,
    guestid: booking.guestid || booking.guestId || booking.guest_id || null,
    hostid: booking.hostid || booking.hostId || booking.host_id || null,
    property_id: booking.property_id || booking.propertyId || null,
  };
};

class BookingRepository {
  async getBookingById(bookingId) {
    if (!bookingId) return null;

    const client = await Database.getInstance();
    const booking = await client.getRepository(Booking).findOne({ where: { id: bookingId } });
    return normalizeBooking(booking);
  }

  async findBookingsForGuestHostProperty({ guestId, hostId, propertyId }) {
    if (!guestId || !hostId || !propertyId) return [];

    const client = await Database.getInstance();
    const bookings = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.guestid = :guestId", { guestId })
      .andWhere("booking.hostid = :hostId", { hostId })
      .andWhere("booking.property_id = :propertyId", { propertyId })
      .getMany();

    return bookings.map(normalizeBooking).filter(Boolean);
  }

  async findBookingsForGuestHost({ guestId, hostId }) {
    if (!guestId || !hostId) return [];

    const client = await Database.getInstance();
    const bookings = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.guestid = :guestId", { guestId })
      .andWhere("booking.hostid = :hostId", { hostId })
      .getMany();

    return bookings.map(normalizeBooking).filter(Boolean);
  }

  async findStaysForHost({ hostId, departedAfter, limit }) {
    if (!hostId) return [];

    const client = await Database.getInstance();
    const bookings = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .select([
        "booking.id",
        "booking.guestid",
        "booking.hostid",
        "booking.property_id",
        "booking.arrivaldate",
        "booking.departuredate",
        "booking.checked_out_at",
      ])
      .where("booking.hostid = :hostId", { hostId })
      .andWhere("booking.departuredate >= :departedAfter", { departedAfter })
      .andWhere("booking.status NOT IN (:...closedStatuses)", { closedStatuses: CLOSED_BOOKING_STATUSES })
      .orderBy("booking.arrivaldate", "ASC")
      .limit(limit)
      .getMany();

    return bookings.map(normalizeBooking).filter(Boolean);
  }

  async hostOwnsProperty(hostId, propertyId) {
    if (!hostId || !propertyId) return false;

    const client = await Database.getInstance();
    const count = await client.getRepository(Property).count({ where: { id: propertyId, hostid: hostId } });
    return count === 1;
  }

  async getPropertyTitle(propertyId) {
    if (!propertyId) return null;

    const client = await Database.getInstance();
    const property = await client
      .getRepository(Property)
      .createQueryBuilder("property")
      .select(["property.id", "property.title"])
      .where("property.id = :propertyId", { propertyId })
      .getOne();
    return property?.title || null;
  }

  async findBookingDetailsForHostBookings({ hostId, bookingIds }) {
    if (!hostId || !Array.isArray(bookingIds) || bookingIds.length === 0) return {};

    const client = await Database.getInstance();
    const repository = client.getRepository(Booking);
    const uniqueBookingIds = [...new Set(bookingIds)];
    const names = {};

    for (let start = 0; start < uniqueBookingIds.length; start += GUEST_NAME_CHUNK_SIZE) {
      const chunk = uniqueBookingIds.slice(start, start + GUEST_NAME_CHUNK_SIZE);
      const bookings = await repository
        .createQueryBuilder("booking")
        .select(["booking.id", "booking.guestname", "booking.booking_source"])
        .where("booking.id IN (:...bookingIds)", { bookingIds: chunk })
        .andWhere("booking.hostid = :hostId", { hostId })
        .getMany();

      for (const booking of bookings) {
        if (booking.guestname || booking.booking_source) {
          names[booking.id] = { guestName: booking.guestname || null, bookingSource: booking.booking_source || null };
        }
      }
    }

    return names;
  }
}

export default BookingRepository;
