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

export function useSiteMinderConnect({ enabled }) {
  const [data, setData] = useState({ loadState: LOAD_STATE.LOADING, hotels: [], properties: [] });
  const [linkingKey, setLinkingKey] = useState(null);
  const [outcome, setOutcome] = useState(null);
  const isLinking = useRef(false);

  const fail = useCallback((error) => {
    console.error("Failed to load the SiteMinder screen:", error);
    setData({ loadState: LOAD_STATE.ERROR, hotels: [], properties: [] });
  }, []);

  const load = useCallback(async () => {
    setOutcome(null);
    setData({ loadState: LOAD_STATE.LOADING, hotels: [], properties: [] });
    try {
      const [hotels, properties] = await Promise.all([getSiteMinderHotels(), loadProperties()]);
      setData({ loadState: LOAD_STATE.READY, hotels, properties });
    } catch (error) {
      fail(error);
    }
  }, [fail]);

  const refreshHotels = async () => {
    try {
      const hotels = await getSiteMinderHotels();
      setData((current) => ({ ...current, hotels }));
    } catch (error) {
      fail(error);
    }
  };

  const link = async ({ hotelCode, roomTypeCode, domitsPropertyId }) => {
    if (isLinking.current) return;
    isLinking.current = true;
    const key = roomKey(hotelCode, roomTypeCode);
    setLinkingKey(key);
    setOutcome(null);
    let result;
    try {
      const { fullSyncQueued } = await linkSiteMinderVilla({ hotelCode, roomTypeCode, domitsPropertyId });
      result = { key, fullSyncQueued: Boolean(fullSyncQueued), errorCode: null };
    } catch (error) {
      console.error("Failed to link a property to SiteMinder:", error);
      result = { key, errorCode: error?.code || SITEMINDER_GENERAL_ERROR };
    }
    await refreshHotels();
    setOutcome(result);
    setLinkingKey(null);
    isLinking.current = false;
  };

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);

  return { ...data, linkingKey, outcome, link, reload: load };
}
