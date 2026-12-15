import { describe, expect, it, jest } from "@jest/globals";
import { createHandler } from "../../functions/SiteMinder-Integration/index.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const HOTELS = { hotels: [{ hotelCode: "PMSXTEST1", rooms: [], roomsError: null }] };

const build = () => {
  const services = {
    hotelOverview: { list: jest.fn(async () => HOTELS) },
    hotelAssignment: { assign: jest.fn() },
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
