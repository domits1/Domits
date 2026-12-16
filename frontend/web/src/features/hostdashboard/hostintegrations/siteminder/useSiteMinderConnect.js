import { useCallback, useEffect, useRef, useState } from "react";
import { getSiteMinderHotels, linkSiteMinderVilla, SITEMINDER_GENERAL_ERROR } from "./siteMinderApi";
import { fetchListingsFromHostDashboard } from "../../../../services/hostPropertyService";
import { getAccessToken } from "../../../../services/getAccessToken";

export const LOAD_STATE = Object.freeze({ LOADING: "loading", READY: "ready", ERROR: "error" });

const HTTP_NOT_FOUND = 404;

export const roomKey = (hotelCode, roomTypeCode) => `${hotelCode}:${roomTypeCode}`;

const toProperty = (listing) => {
  const id = String(listing?.property?.id || "").trim();
  return id ? { id, title: listing.property.title || id } : null;
};

const loadProperties = async () => {
  const { listings, status } = await fetchListingsFromHostDashboard(getAccessToken());
  if (status === HTTP_NOT_FOUND) return [];
  if (!listings) throw new Error(`Could not load the host's properties (${status}).`);
  return listings.map(toProperty).filter(Boolean);
};

const withLink = (hotels, { hotelCode, roomTypeCode, domitsPropertyId }) =>
  hotels.map((hotel) =>
    hotel.hotelCode === hotelCode
      ? {
          ...hotel,
          rooms: hotel.rooms.map((room) =>
            room.roomTypeCode === roomTypeCode ? { ...room, domitsPropertyIds: [domitsPropertyId] } : room
          ),
        }
      : hotel
  );

export function useSiteMinderConnect({ enabled }) {
  const [data, setData] = useState({ loadState: LOAD_STATE.LOADING, hotels: [], properties: [] });
  const [isStale, setIsStale] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [linkingKey, setLinkingKey] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const isWorking = useRef(false);

  const load = useCallback(async () => {
    setOutcome(null);
    setIsStale(false);
    setData({ loadState: LOAD_STATE.LOADING, hotels: [], properties: [] });
    try {
      const [hotels, properties] = await Promise.all([getSiteMinderHotels(), loadProperties()]);
      setData({ loadState: LOAD_STATE.READY, hotels, properties });
    } catch (error) {
      console.error("Failed to load the SiteMinder screen:", error);
      setData({ loadState: LOAD_STATE.ERROR, hotels: [], properties: [] });
    }
  }, []);

  const oneAtATime = async (work) => {
    if (isWorking.current) return;
    isWorking.current = true;
    setIsBusy(true);
    try {
      await work();
    } finally {
      setIsBusy(false);
      isWorking.current = false;
    }
  };

  const refreshHotels = async () => {
    try {
      const hotels = await getSiteMinderHotels();
      setData((current) => ({ ...current, hotels }));
      setIsStale(false);
    } catch (error) {
      console.error("Failed to refresh the SiteMinder hotels:", error);
      setIsStale(true);
    }
  };

  const sendLink = async ({ hotelCode, roomTypeCode, domitsPropertyId }) => {
    try {
      const { fullSyncQueued } = await linkSiteMinderVilla({ hotelCode, roomTypeCode, domitsPropertyId });
      setData((current) => ({
        ...current,
        hotels: withLink(current.hotels, { hotelCode, roomTypeCode, domitsPropertyId }),
      }));
      return { fullSyncQueued, errorCode: null };
    } catch (error) {
      console.error("Failed to link a property to SiteMinder:", error);
      return { errorCode: error?.code || SITEMINDER_GENERAL_ERROR };
    }
  };

  const link = ({ roomName, ...choice }) =>
    oneAtATime(async () => {
      const key = roomKey(choice.hotelCode, choice.roomTypeCode);
      setLinkingKey(key);
      setOutcome(null);
      const result = await sendLink(choice);
      await refreshHotels();
      setOutcome({ key, roomName, ...result });
      setLinkingKey(null);
    });

  const refresh = () => oneAtATime(refreshHotels);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  return { ...data, isStale, isBusy, linkingKey, outcome, link, refresh, reload: load };
}
