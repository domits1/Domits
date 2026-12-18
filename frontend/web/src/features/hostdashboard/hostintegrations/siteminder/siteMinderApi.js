import { getIdToken } from "../../../../services/getAccessToken";

export const SITEMINDER_GENERAL_ERROR = "SITEMINDER_REQUEST_FAILED";

const apiBase = () => {
  const address = String(process.env.REACT_APP_SITEMINDER_API_URL || "").trim();
  return address.endsWith("/") ? address.slice(0, -1) : address;
};

export const isSiteMinderEnabled = () => apiBase() !== "";

const siteMinderError = ({ code = SITEMINDER_GENERAL_ERROR, status = null, cause } = {}) =>
  Object.assign(new Error(`SiteMinder request failed: ${code}`, { cause }), { code, status });

const readJson = async (response) => {
  try {
    return JSON.parse(await response.text());
  } catch {
    return null;
  }
};

const requestSiteMinder = async (path, { method, body }) => {
  let response;
  try {
    const authorization = { Authorization: `Bearer ${await getIdToken()}` };
    response = await fetch(`${apiBase()}${path}`, {
      method,
      ...(body === undefined
        ? { headers: authorization }
        : { headers: { ...authorization, "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw siteMinderError({ cause: error });
  }

  const data = await readJson(response);
  if (!response.ok || data === null) {
    throw siteMinderError({ code: data?.code, status: response.status });
  }
  return data;
};

const isHotel = (hotel) => Boolean(hotel?.hotelCode) && Array.isArray(hotel.rooms);

export const getSiteMinderHotels = async () => {
  const { hotels } = await requestSiteMinder("/integrations/siteminder/hotels", { method: "GET" });
  if (!Array.isArray(hotels) || !hotels.every(isHotel)) throw siteMinderError();
  return hotels;
};

export const linkSiteMinderVilla = async ({ hotelCode, roomTypeCode, domitsPropertyId }) => {
  const result = await requestSiteMinder("/integrations/siteminder/links", {
    method: "POST",
    body: { hotelCode, roomTypeCode, domitsPropertyId },
  });
  if (typeof result.fullSyncQueued !== "boolean") throw siteMinderError();
  return result;
};
