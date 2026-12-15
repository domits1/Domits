const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Content-Type": "application/json",
};

export const jsonResponse = (statusCode, body) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

export const preflightResponse = () => ({ statusCode: 200, headers: HEADERS, body: "" });

const REFUSAL_STATUS = new Map([
  ["SITEMINDER_MAPPING_INVALID", 400],
  ["SITEMINDER_MAPPING_PROPERTY_NOT_OWNED", 403],
  ["SITEMINDER_HOTEL_NOT_ASSIGNED", 403],
  ["SITEMINDER_MAPPING_PROPERTY_NOT_FOUND", 404],
  ["SITEMINDER_ROOM_TYPE_NOT_FOUND", 404],
  ["SITEMINDER_HOTEL_HAS_NO_ROOM_RATES", 409],
  ["SITEMINDER_PROPERTY_ALREADY_MAPPED", 409],
  ["SITEMINDER_ROOM_TYPE_ALREADY_MAPPED", 409],
  ["SITEMINDER_VILLA_ALREADY_LINKED", 409],
]);

export const errorResponse = (error) => {
  const refusal = REFUSAL_STATUS.get(error.code);
  if (refusal) return jsonResponse(refusal, { code: error.code, message: error.message });
  if (error.name === "SiteMinderApiError") {
    return jsonResponse(502, { code: "SITEMINDER_UNAVAILABLE", message: "SiteMinder did not answer. Try again later." });
  }
  return jsonResponse(500, { code: "SITEMINDER_REQUEST_FAILED", message: "Something went wrong. Try again later." });
};
