import { GuestScreeningRepository } from "../data/guestScreeningRepository.js";
import { toHostScreening } from "../util/guestScreeningStatus.js";

const isVisible = (env) => String(env.GUEST_SCREENING_VISIBLE ?? "").trim() === "true";

const withScreening = (property, assessmentByBooking, now) => ({
  ...property,
  res: {
    ...property.res,
    response: property.res.response.map((booking) => ({
      ...booking,
      guestScreening: toHostScreening({ booking, assessment: assessmentByBooking.get(booking.id), now }),
    })),
  },
});

export class GuestScreeningService {
  constructor({ repository = new GuestScreeningRepository(), env = process.env, logger = console } = {}) {
    this.repository = repository;
    this.env = env;
    this.logger = logger;
  }

  async addToReservations(reservations, now = Date.now()) {
    if (!isVisible(this.env)) {
      return reservations;
    }

    const properties = reservations.response;
    let assessments;
    try {
      assessments = await this.repository.listByPropertyIds(properties.map(({ id }) => id));
    } catch (error) {
      this.logger.error(JSON.stringify({ event: "GUEST_SCREENING_READ_FAILED", message: error.message }));
      return reservations;
    }

    const assessmentByBooking = new Map(assessments.map((assessment) => [assessment.bookingId, assessment]));
    return {
      ...reservations,
      response: properties.map((property) => withScreening(property, assessmentByBooking, now)),
    };
  }
}

export default GuestScreeningService;
