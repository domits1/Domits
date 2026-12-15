const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
  "Content-Type": "application/json",
};

export const jsonResponse = (statusCode, body) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

export const preflightResponse = () => ({ statusCode: 200, headers: HEADERS, body: "" });
