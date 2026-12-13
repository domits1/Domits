import Database from "database";
import { Booking } from "database/models/Booking";
import { GuestRiskAssessment } from "database/models/unified/integrations/GuestRiskAssessment";

const TRUVI_PROVIDER = "truvi";

export class GuestScreeningRepository {
  async listByPropertyIds(propertyIds) {
    if (propertyIds.length === 0) {
      return [];
    }

    const client = await Database.getInstance();
    return client
      .getRepository(GuestRiskAssessment)
      .createQueryBuilder("assessment")
      .select(["assessment.id", "assessment.bookingId", "assessment.status", "assessment.flaggedReason"])
      .innerJoin(Booking, "booking", "booking.id = assessment.bookingId")
      .where("assessment.provider = :provider", { provider: TRUVI_PROVIDER })
      .andWhere("booking.property_id IN (:...propertyIds)", { propertyIds })
      .getMany();
  }
}

export default GuestScreeningRepository;
