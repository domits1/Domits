import { groupByRoomType, mapRoomRates } from "../util/roomRates.js";
import { SiteMinderMappingError } from "./siteMinderMappingError.js";

export const readHotelRooms = async ({ restClient, hotelCode, logger }) => {
  const roomRates = await restClient.getRoomRates(hotelCode);
  const rooms = groupByRoomType(mapRoomRates(roomRates, { logger, hotelCode }));
  if (rooms.length === 0) {
    throw new SiteMinderMappingError(
      "SITEMINDER_HOTEL_HAS_NO_ROOM_RATES",
      `SiteMinder has no room rates mapped to our PMS for hotel ${hotelCode}`
    );
  }
  return rooms;
};
