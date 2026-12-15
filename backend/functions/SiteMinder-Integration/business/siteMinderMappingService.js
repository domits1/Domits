import { SITEMINDER_CHANNEL } from "../util/siteMinderConfig.js";
import { MappingConflictError } from "../.shared/integrations/repositories/integrationPropertyRepository.js";
import { SiteMinderMappingError, requireText } from "./siteMinderMappingError.js";
import { readHotelRooms } from "./siteMinderHotelRooms.js";

const ACTIVE = "ACTIVE";
const INACTIVE = "INACTIVE";

export { SiteMinderMappingError };

const isActive = (row) => String(row?.status ?? "").toUpperCase() === ACTIVE;

export class SiteMinderMappingService {
  constructor({ restClient, accounts, props, roomTypes, ratePlans, propertyLookup, fullSync, logger = console }) {
    Object.assign(this, { restClient, accounts, props, roomTypes, ratePlans, propertyLookup, fullSync, logger });
  }

  async syncRoomType({ userId, domitsPropertyId, hotelCode, roomTypeCode }) {
    const owner = requireText(userId, "userId");
    const propertyId = requireText(domitsPropertyId, "domitsPropertyId");
    const hotel = requireText(hotelCode, "hotelCode");
    const roomCode = requireText(roomTypeCode, "roomTypeCode");

    await this.#checkOwner(owner, propertyId);
    const account = await this.#hotelAccount(owner, hotel);
    await this.#checkVillaHasNoOtherHotel(propertyId, account.id);
    await this.#checkRoomLinks({ accountId: account.id, hotel, roomCode, propertyId });

    const rooms = await readHotelRooms({ restClient: this.restClient, hotelCode: hotel, logger: this.logger });
    const room = rooms.find((candidate) => candidate.roomTypeCode === roomCode);
    if (!room) {
      throw new SiteMinderMappingError("SITEMINDER_ROOM_TYPE_NOT_FOUND", `SiteMinder hotel ${hotel} has no room type ${roomCode}`);
    }

    const base = { integrationAccountId: account.id, domitsPropertyId: propertyId, externalPropertyId: hotel };
    await this.#linkProperty(base);
    for (const plan of room.ratePlans) {
      await this.ratePlans.upsert({
        ...base,
        externalRoomTypeId: room.roomTypeCode,
        externalRatePlanId: plan.ratePlanCode,
        externalRatePlanName: plan.ratePlanName,
        status: ACTIVE,
      });
    }
    const deactivated = await this.#deactivateRemoved(base, [room]);
    const fullSyncQueued = await this.#linkRoomType(base, room);
    await this.#checkRoomStillFree(base, room.roomTypeCode);

    return {
      hotelCode: hotel,
      roomTypeCode: room.roomTypeCode,
      integrationAccountId: account.id,
      ratePlans: room.ratePlans.length,
      deactivated,
      fullSyncQueued,
    };
  }

  async #checkOwner(userId, domitsPropertyId) {
    const property = await this.propertyLookup.getDomitsPropertyContext(domitsPropertyId);
    if (!property) {
      throw new SiteMinderMappingError("SITEMINDER_MAPPING_PROPERTY_NOT_FOUND", "Domits property not found");
    }
    if (property.hostId !== userId) {
      throw new SiteMinderMappingError("SITEMINDER_MAPPING_PROPERTY_NOT_OWNED", "Only the owner of this property can map it to SiteMinder");
    }
  }

  async #hotelAccount(userId, hotelCode) {
    const account = await this.accounts.findByChannelAndExternalAccountId(SITEMINDER_CHANNEL, hotelCode);
    if (account?.userId !== userId || account.status !== "CONNECTED") {
      throw new SiteMinderMappingError("SITEMINDER_HOTEL_NOT_ASSIGNED", `SiteMinder hotel ${hotelCode} is not assigned to this host`);
    }
    return account;
  }

  // The shared repository refuses a listing that is already linked to another hotel (#506, design
  // note D2); SiteMinder has no flow to move a listing, so the refusal stays, with a SiteMinder code.
  async #linkProperty(base) {
    try {
      await this.props.upsert({ ...base, status: ACTIVE });
    } catch (error) {
      if (!(error instanceof MappingConflictError)) throw error;
      throw new SiteMinderMappingError(
        "SITEMINDER_PROPERTY_ALREADY_MAPPED",
        `Domits property ${base.domitsPropertyId} is already linked to SiteMinder hotel ${error.existingExternalPropertyId}`
      );
    }
  }

  async #linkRoomType(base, room) {
    const link = { ...base, externalRoomTypeId: room.roomTypeCode, externalRoomTypeName: room.roomTypeName, status: ACTIVE };
    const alreadyLinked = (await this.roomTypes.listByAccountId(base.integrationAccountId)).some(
      (row) =>
        row.domitsPropertyId === base.domitsPropertyId &&
        row.externalPropertyId === base.externalPropertyId &&
        row.externalRoomTypeId === room.roomTypeCode &&
        isActive(row)
    );
    if (alreadyLinked) {
      await this.roomTypes.upsert(link);
      return false;
    }
    return this.fullSync.linkVilla(link);
  }

  async #checkRoomStillFree(base, roomCode) {
    const rivals = (await this.roomTypes.listByAccountId(base.integrationAccountId)).filter(
      (row) =>
        row.externalPropertyId === base.externalPropertyId &&
        row.externalRoomTypeId === roomCode &&
        row.domitsPropertyId !== base.domitsPropertyId &&
        isActive(row)
    );
    if (rivals.length === 0) return;

    await this.roomTypes.upsert({ ...base, externalRoomTypeId: roomCode, status: INACTIVE });
    throw new SiteMinderMappingError(
      "SITEMINDER_ROOM_TYPE_ALREADY_MAPPED",
      `SiteMinder room type ${roomCode} of hotel ${base.externalPropertyId} was linked to another Domits property at the same moment`
    );
  }

  async #checkVillaHasNoOtherHotel(domitsPropertyId, accountId) {
    for (const row of await this.props.listActiveByDomitsPropertyId(domitsPropertyId)) {
      if (row.integrationAccountId === accountId) continue;
      const other = await this.accounts.getById(row.integrationAccountId);
      if (other?.channel === SITEMINDER_CHANNEL) {
        throw new SiteMinderMappingError(
          "SITEMINDER_PROPERTY_ALREADY_MAPPED",
          `Domits property ${domitsPropertyId} is already linked to SiteMinder hotel ${row.externalPropertyId}`
        );
      }
    }
  }

  async #checkRoomLinks({ accountId, hotel, roomCode, propertyId }) {
    const activeInHotel = (await this.roomTypes.listByAccountId(accountId)).filter((row) => row.externalPropertyId === hotel && isActive(row));
    if (activeInHotel.some((row) => row.externalRoomTypeId === roomCode && row.domitsPropertyId !== propertyId)) {
      throw new SiteMinderMappingError(
        "SITEMINDER_ROOM_TYPE_ALREADY_MAPPED",
        `SiteMinder room type ${roomCode} of hotel ${hotel} is already linked to another Domits property`
      );
    }
    if (activeInHotel.some((row) => row.domitsPropertyId === propertyId && row.externalRoomTypeId !== roomCode)) {
      throw new SiteMinderMappingError(
        "SITEMINDER_VILLA_ALREADY_LINKED",
        `Domits property ${propertyId} is already linked to another room type of SiteMinder hotel ${hotel}`
      );
    }
  }

  async #deactivateRemoved(base, rooms) {
    const planKeys = new Set(rooms.flatMap((room) => room.ratePlans.map((plan) => `${room.roomTypeCode}\u0000${plan.ratePlanCode}`)));
    const ofThisHotel = (row) => row.externalPropertyId === base.externalPropertyId && row.domitsPropertyId === base.domitsPropertyId && isActive(row);
    let count = 0;

    for (const row of (await this.ratePlans.listByAccountId(base.integrationAccountId)).filter(ofThisHotel)) {
      if (!planKeys.has(`${row.externalRoomTypeId}\u0000${row.externalRatePlanId}`)) {
        await this.ratePlans.upsert({ ...base, externalRoomTypeId: row.externalRoomTypeId, externalRatePlanId: row.externalRatePlanId, status: INACTIVE });
        count += 1;
      }
    }
    return count;
  }
}

export default SiteMinderMappingService;
