import Database from "database";
import { Property } from "database/models/Property";
import { Review } from "database/models/Review";
import { Team_Member } from "database/models/Team_Member";

export class ReviewAlertRecipientRepository {
  async resolve(event, userId) {
    const database = await Database.getInstance();
    const property = await database.getRepository(Property).findOne({ where: { id: event.propertyId } });
    if (!property?.hostid) return [];
    if (event.reviewId) {
      const review = await database.getRepository(Review).findOne({
        where: { id: event.reviewId, property_id: property.id, status: "PUBLISHED",
          publication_status: "PUBLISHED", review_type: "GUEST_TO_PROPERTY" },
        select: ["id", "overall_rating"],
      });
      if (!review) return [];
    }
    const owners = userId === undefined || property.hostid === userId ? [{ userId: property.hostid, role: "owner" }] : [];
    if (userId === property.hostid) return owners;
    const managers = await database.getRepository(Team_Member).find({ where: {
      host_id: property.hostid, status: "active", role: "Property Operations Manager",
      ...(userId === undefined ? {} : { member_user_id: userId }),
    } });
    return [
      ...owners,
      ...[...new Set(managers.map(member => member.member_user_id).filter(id => id && id !== property.hostid))]
        .map(userId => ({ userId, role: "manager" })),
    ];
  }
}
