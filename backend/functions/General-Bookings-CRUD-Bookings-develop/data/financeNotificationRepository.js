import Database from "database";
import { Team_Member } from "database/models/Team_Member";
import { Property_Owner } from "database/models/Property_Owner";
import { Property_Owner_Property } from "database/models/Property_Owner_Property";
import { Host_Notification_Preferences } from "database/models/Host_Notification_Preferences";
import { In, IsNull, LessThanOrEqual, MoreThan } from "typeorm";

class FinanceNotificationRepository {
  async getActiveTeamMembers(hostId) {
    const dataSource = await Database.getInstance();
    return dataSource.getRepository(Team_Member).find({
      where: { host_id: hostId, status: "active" },
    });
  }

  async getActivePropertyOwners(hostId, propertyId, asOf = Date.now()) {
    if (!hostId || !propertyId) return [];

    const dataSource = await Database.getInstance();
    const assignments = await dataSource.getRepository(Property_Owner_Property).find({
      select: { owner_id: true },
      where: [
        {
          host_id: hostId,
          property_id: propertyId,
          effective_from: LessThanOrEqual(asOf),
          effective_to: IsNull(),
        },
        {
          host_id: hostId,
          property_id: propertyId,
          effective_from: LessThanOrEqual(asOf),
          effective_to: MoreThan(asOf),
        },
      ],
    });
    const ownerIds = [...new Set(assignments.map(({ owner_id }) => owner_id).filter(Boolean))];
    if (ownerIds.length === 0) return [];

    return dataSource.getRepository(Property_Owner).find({
      select: { id: true, email: true, owner_user_id: true },
      where: { id: In(ownerIds), host_id: hostId, status: "active" },
    });
  }

  async getHostNotificationPreferencesForUsers(userIds) {
    const uniqueUserIds = [...new Set(userIds.filter(Boolean))];
    if (uniqueUserIds.length === 0) return [];

    const dataSource = await Database.getInstance();
    return dataSource.getRepository(Host_Notification_Preferences).find({
      where: { user_id: In(uniqueUserIds) },
    });
  }
}

export default FinanceNotificationRepository;
