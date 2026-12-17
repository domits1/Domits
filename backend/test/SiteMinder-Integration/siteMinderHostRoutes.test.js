import { describe, expect, it, jest } from "@jest/globals";
import { SiteMinderMappingService } from "../../functions/SiteMinder-Integration/business/siteMinderMappingService.js";
import { fakeTables } from "./siteMinderFakeTables.js";
import { SiteMinderMappingError } from "../../functions/SiteMinder-Integration/business/siteMinderMappingError.js";
import { SiteMinderApiError } from "../../functions/SiteMinder-Integration/data/siteMinderRestClient.js";
import { createHandler } from "../../functions/SiteMinder-Integration/index.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const HOTELS = { hotels: [{ hotelCode: "PMSXTEST1", rooms: [], roomsError: null }] };

const LINK = { hotelCode: "PMSXTEST1", roomTypeCode: "DORM", domitsPropertyId: "villa-1" };
const LINKED = { hotelCode: "PMSXTEST1", roomTypeCode: "DORM", integrationAccountId: "account-1", ratePlans: 2, deactivated: 0, fullSyncQueued: true };

const build = () => {
  const services = {
    hotelOverview: { list: jest.fn(async () => HOTELS) },
    hotelAssignment: { assign: jest.fn() },
    mapping: { syncRoomType: jest.fn(async () => LINKED) },
  };
  const createServices = jest.fn(async () => services);
  const logger = { error: jest.fn() };
  const handler = createHandler({ createServices, secretRepositoryFactory: () => ({}), env: { SITEMINDER_PMS_CODE: "PMSXTEST" }, logger });
  return { handler, services, createServices, logger };
};

const request = (httpMethod, path, { userId = "host-1", ...rest } = {}) => ({
  httpMethod,
  path,
  requestContext: { authorizer: userId ? { claims: { sub: userId } } : null },
  ...rest,
});

const answer = ({ statusCode, body }) => ({ statusCode, body: JSON.parse(body) });

describe("SiteMinder-Integration host routes", () => {
  it("answers the hotels of the host in the token, also when the query names another host", async () => {
    const { handler, services } = build();

    const response = await handler(request("GET", "/integrations/siteminder/hotels", { queryStringParameters: { userId: "host-2" } }));

    expect(services.hotelOverview.list).toHaveBeenCalledWith({ userId: "host-1" });
    expect(answer(response)).toEqual({ statusCode: 200, body: HOTELS });
    expect(response.headers["Access-Control-Allow-Origin"]).toBe("*");
  });

  it("answers 401 without a user in the token and reads no secret or table", async () => {
    const { handler, createServices } = build();

    const response = await handler(request("GET", "/integrations/siteminder/hotels", { userId: null }));

    expect(answer(response)).toEqual({ statusCode: 401, body: { code: "UNAUTHORIZED", message: "Sign in to use SiteMinder" } });
    expect(createServices).not.toHaveBeenCalled();
  });

  it("answers the browser's preflight without a user", async () => {
    const { handler, createServices } = build();

    const response = await handler(request("OPTIONS", "/integrations/siteminder/hotels", { userId: null }));

    expect(response.statusCode).toBe(200);
    expect(response.headers).toMatchObject({
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
    });
    expect(createServices).not.toHaveBeenCalled();
  });

  it.each([
    ["GET", "/integrations/siteminder/unknown"],
    ["DELETE", "/integrations/siteminder/hotels"],
  ])("answers 404 for %s %s", async (method, path) => {
    const { handler, createServices } = build();

    expect((await handler(request(method, path))).statusCode).toBe(404);
    expect(createServices).not.toHaveBeenCalled();
  });

  it("never starts a task from a request, so a host cannot assign a hotel", async () => {
    const { handler, services } = build();
    const task = { task: "assign-hotel", userId: "host-1", hotelCode: "PMSXTEST1" };

    const response = await handler({ ...request("POST", "/integrations/siteminder/assign"), ...task, body: JSON.stringify(task) });

    expect(response.statusCode).toBe(404);
    expect(services.hotelAssignment.assign).not.toHaveBeenCalled();
  });

  it("hides the text of an unexpected error from the host and logs it", async () => {
    const { handler, services, logger } = build();
    services.hotelOverview.list.mockRejectedValueOnce(new Error("relation does not exist"));

    const response = await handler(request("GET", "/integrations/siteminder/hotels"));

    expect(answer(response)).toEqual({ statusCode: 500, body: { code: "SITEMINDER_REQUEST_FAILED", message: "Something went wrong. Try again later." } });
    expect(logger.error.mock.calls[0][0]).toContain("relation does not exist");
  });
});

describe("SiteMinder-Integration link route", () => {
  const postLink = (handler, body, options) =>
    handler(request("POST", "/integrations/siteminder/links", { body: typeof body === "string" ? body : JSON.stringify(body), ...options }));

  it("links the villa as the host in the token, never as a user from the body", async () => {
    const { handler, services } = build();

    const response = await postLink(handler, { ...LINK, userId: "host-2", task: "assign-hotel" });

    expect(services.mapping.syncRoomType).toHaveBeenCalledWith({ ...LINK, userId: "host-1" });
    expect(answer(response)).toEqual({ statusCode: 200, body: LINKED });
  });

  it("answers 401 without a user in the token and links nothing", async () => {
    const { handler, createServices } = build();

    expect((await postLink(handler, LINK, { userId: null })).statusCode).toBe(401);
    expect(createServices).not.toHaveBeenCalled();
  });

  it.each([["not json"], [""], ["null"], ["[]"], ['"text"']])("answers 400 for the body %p and links nothing", async (body) => {
    const { handler, createServices } = build();

    const response = await postLink(handler, body);

    expect(answer(response)).toEqual({ statusCode: 400, body: { code: "SITEMINDER_MAPPING_INVALID", message: "The request body must be a JSON object" } });
    expect(createServices).not.toHaveBeenCalled();
  });

  it.each([
    ["SITEMINDER_MAPPING_INVALID", 400],
    ["SITEMINDER_MAPPING_PROPERTY_NOT_OWNED", 403],
    ["SITEMINDER_HOTEL_NOT_ASSIGNED", 403],
    ["SITEMINDER_MAPPING_PROPERTY_NOT_FOUND", 404],
    ["SITEMINDER_ROOM_TYPE_NOT_FOUND", 404],
    ["SITEMINDER_HOTEL_HAS_NO_ROOM_RATES", 409],
    ["SITEMINDER_PROPERTY_ALREADY_MAPPED", 409],
    ["SITEMINDER_ROOM_TYPE_ALREADY_MAPPED", 409],
    ["SITEMINDER_VILLA_ALREADY_LINKED", 409],
  ])("answers the refusal %s with status %i and its code, so the screen can explain it", async (code, statusCode) => {
    const { handler, services, logger } = build();
    services.mapping.syncRoomType.mockRejectedValueOnce(new SiteMinderMappingError(code, "refused"));

    expect(answer(await postLink(handler, LINK))).toEqual({ statusCode, body: { code, message: "refused" } });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("answers 502 and writes nothing when SiteMinder fails inside the real mapping service", async () => {
    const tables = fakeTables();
    tables.rows.accounts.push({ id: "account-1", userId: "host-1", channel: "SITEMINDER", externalAccountId: "PMSXTEST1", status: "CONNECTED" });
    const fullSync = { linkVilla: jest.fn() };
    const mapping = new SiteMinderMappingService({
      ...tables,
      fullSync,
      restClient: {
        getRoomRates: jest.fn(async () => {
          throw new SiteMinderApiError(503, "upstream detail", { traceToken: "trace-2" });
        }),
      },
      propertyLookup: { getDomitsPropertyContext: async (propertyId) => ({ propertyId, hostId: "host-1" }) },
    });
    const logger = { error: jest.fn() };
    const handler = createHandler({ createServices: async () => ({ mapping }), secretRepositoryFactory: () => ({}), env: {}, logger });

    const response = await postLink(handler, LINK);

    expect(answer(response)).toEqual({
      statusCode: 502,
      body: { code: "SITEMINDER_UNAVAILABLE", message: "SiteMinder did not answer. Try again later." },
    });
    expect(tables.rows.props).toEqual([]);
    expect(tables.rows.roomTypes).toEqual([]);
    expect(fullSync.linkVilla).not.toHaveBeenCalled();
  });

  it("answers 502 when SiteMinder fails, without SiteMinder's own text", async () => {
    const { handler, services, logger } = build();
    services.mapping.syncRoomType.mockRejectedValueOnce(new SiteMinderApiError(503, "upstream detail", { traceToken: "trace-1" }));

    expect(answer(await postLink(handler, LINK))).toEqual({
      statusCode: 502,
      body: { code: "SITEMINDER_UNAVAILABLE", message: "SiteMinder did not answer. Try again later." },
    });
    expect(JSON.parse(logger.error.mock.calls[0][0])).toMatchObject({ status: 503, traceToken: "trace-1" });
  });
});
