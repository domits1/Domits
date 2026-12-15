import { SITEMINDER_CHANNEL } from "../util/siteMinderConfig.js";
import { readHotelRooms } from "./siteMinderHotelRooms.js";
import { requireText } from "./siteMinderMappingError.js";

const ROOMS_UNAVAILABLE = "SITEMINDER_UNAVAILABLE";

const isAssignedHotel = (account) => account.channel === SITEMINDER_CHANNEL && account.status === "CONNECTED";
const isActive = (row) => String(row?.status ?? "").toUpperCase() === "ACTIVE";

export class SiteMinderHotelOverview {
  constructor({ accounts, roomTypes, restClient, logger = console }) {
    Object.assign(this, { accounts, roomTypes, restClient, logger });
  }

  async list({ userId }) {
    const host = requireText(userId, "userId");
    const accounts = (await this.accounts.listByUserId(host)).filter(isAssignedHotel);
    return { hotels: await Promise.all(accounts.map((account) => this.#hotel(account))) };
  }

  async #hotel({ id, externalAccountId: hotelCode }) {
    const [links, { rooms, roomsError }] = await Promise.all([this.#linkedVillas(id, hotelCode), this.#rooms(hotelCode)]);
    return {
      hotelCode,
      rooms: rooms.map(({ roomTypeCode, roomTypeName }) => ({
        roomTypeCode,
        roomTypeName,
        domitsPropertyId: links.get(roomTypeCode) ?? null,
      })),
      roomsError,
    };
  }

  async #linkedVillas(accountId, hotelCode) {
    const rows = await this.roomTypes.listByAccountId(accountId);
    return new Map(
      rows
        .filter((row) => row.externalPropertyId === hotelCode && isActive(row))
        .map((row) => [row.externalRoomTypeId, row.domitsPropertyId])
    );
  }

  async #rooms(hotelCode) {
    try {
      return { rooms: await readHotelRooms({ restClient: this.restClient, hotelCode, logger: this.logger }), roomsError: null };
    } catch (error) {
      if (error.code === "SITEMINDER_HOTEL_HAS_NO_ROOM_RATES") return { rooms: [], roomsError: null };
      this.logger.warn(
        JSON.stringify({
          event: "SITEMINDER_HOTEL_ROOMS_UNAVAILABLE",
          hotelCode,
          status: error.status ?? null,
          traceToken: error.traceToken ?? null,
          message: error.message,
        })
      );
      return { rooms: [], roomsError: ROOMS_UNAVAILABLE };
    }
  }
}

export default SiteMinderHotelOverview;
