const mockChannelManagementControllerMethods = {
  checkChannexStatus: jest.fn(),
  checkHoliduStatus: jest.fn(),
  syncChannexBookingAvailability: jest.fn(),
  syncChannexCalendarChange: jest.fn(),
  pollLatestChannexBookings: jest.fn(),
  pullLatestChannexBookings: jest.fn(),
  receiveChannexBookingWebhook: jest.fn(),
  getChannexHealth: jest.fn(),
  turnOnDistribution: jest.fn(),
  createDistributionConnectSession: jest.fn(),
  listDistributionListings: jest.fn(),
  refreshDistributionListing: jest.fn(),
  disconnectDistributionChannel: jest.fn(),
};

jest.mock("../.shared/channelManagement/controller/channelManagementController.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockChannelManagementControllerMethods),
}));

const { handler } = require("./index.js");

const allControllerMethods = Object.values(mockChannelManagementControllerMethods);

const buildHttpEvent = ({ method = "GET", path, query = {}, body = null, headers = {}, sub = null }) => ({
  httpMethod: method,
  path,
  queryStringParameters: query,
  headers,
  body,
  ...(sub ? { requestContext: { authorizer: { claims: { sub } } } } : {}),
});

const parseBody = (response) => JSON.parse(response.body);

describe("ChannelManagement handler contracts", () => {
  const originalAllowlist = process.env.CHANNEX_CERTIFICATION_USER_IDS;

  beforeEach(() => {
    process.env.CHANNEX_CERTIFICATION_USER_IDS = "host-1";
    allControllerMethods.forEach((method) => method.mockReset());
  });

  afterAll(() => {
    if (originalAllowlist === undefined) {
      delete process.env.CHANNEX_CERTIFICATION_USER_IDS;
    } else {
      process.env.CHANNEX_CERTIFICATION_USER_IDS = originalAllowlist;
    }
  });

  test("entry point has no UnifiedMessaging dependency", () => {
    const source = fs.readFileSync(path.join(__dirname, "index.js"), "utf8");

    expect(source).not.toContain("UnifiedMessaging");
    expect(source).not.toContain("unifiedMessagingHandler");
  });

  test.each([
    [
      "/default/integrations/channex/status",
      mockChannelManagementControllerMethods.checkChannexStatus,
      { channel: "CHANNEX", status: "CONNECTED" },
    ],
    [
      "/default/integrations/holidu/status",
      mockChannelManagementControllerMethods.checkHoliduStatus,
      { channel: "HOLIDU", status: "CONNECTED" },
    ],
  ])("GET %s delegates through the existing integration controller", async (path, controllerMethod, body) => {
    controllerMethod.mockResolvedValue({ statusCode: 200, response: body });
    const event = buildHttpEvent({ path, sub: "host-1" });

    const response = await handler(event);

    expect(response.statusCode).toBe(200);
    expect(response.headers["Access-Control-Allow-Origin"]).toBe("*");
    expect(parseBody(response)).toEqual(body);
    expect(controllerMethod).toHaveBeenCalledWith(
      expect.objectContaining({ path, queryStringParameters: { userId: "host-1" } })
    );
    expect(mockChannelManagementControllerMethods.pollLatestChannexBookings).not.toHaveBeenCalled();
  });

  test.each([
    [
      "/integrations/channex/booking-availability/sync",
      mockChannelManagementControllerMethods.syncChannexBookingAvailability,
      { syncType: "booking-availability", overallSuccess: true },
    ],
    [
      "/integrations/channex/calendar-change/sync",
      mockChannelManagementControllerMethods.syncChannexCalendarChange,
      { syncType: "calendar-change", overallSuccess: true },
    ],
  ])("POST %s preserves the direct invocation contract", async (path, controllerMethod, evidence) => {
    controllerMethod.mockResolvedValue({ statusCode: 200, response: evidence });
    const event = buildHttpEvent({
      method: "POST",
      path,
      headers: { "x-domits-internal-token": "internal-token" },
      body: JSON.stringify({ domitsPropertyId: "property-1" }),
    });

    const response = await handler(event);

    expect(response.statusCode).toBe(200);
    expect(parseBody(response)).toEqual(evidence);
    expect(controllerMethod).toHaveBeenCalledWith(event);
    expect(mockChannelManagementControllerMethods.pollLatestChannexBookings).not.toHaveBeenCalled();
  });

  test("explicit EventBridge polling preserves the existing disabled response", async () => {
    const disabledResponse = {
      channel: "CHANNEX",
      action: "poll-latest-bookings",
      enabled: false,
      calledProvider: false,
      overallSuccess: true,
    };
    mockChannelManagementControllerMethods.pollLatestChannexBookings.mockResolvedValue({
      statusCode: 200,
      response: disabledResponse,
    });
    const event = {
      source: "domits.channex.booking-poll",
      action: "CHANNEX_BOOKING_POLL",
      enabled: true,
      trigger: "EVENTBRIDGE_POLL",
    };

    const response = await handler(event);

    expect(response.statusCode).toBe(200);
    expect(parseBody(response)).toEqual(disabledResponse);
    expect(mockChannelManagementControllerMethods.pollLatestChannexBookings).toHaveBeenCalledWith(event);
  });

  // Channex has no Cognito token; the controller checks the X-Channex-Webhook-Secret header instead.
  test("POST /webhooks/channex/bookings reaches the controller without Cognito claims", async () => {
    mockChannelManagementControllerMethods.receiveChannexBookingWebhook.mockResolvedValue({
      statusCode: 200,
      response: { outcome: "PROCESSED" },
    });
    const event = buildHttpEvent({
      method: "POST",
      path: "/default/webhooks/channex/bookings",
      headers: { "X-Channex-Webhook-Secret": "secret" },
      body: JSON.stringify({ event: "booking", property_id: "channex-1" }),
    });

    const response = await handler(event);

    expect(response.statusCode).toBe(200);
    expect(parseBody(response)).toEqual({ outcome: "PROCESSED" });
    expect(mockChannelManagementControllerMethods.receiveChannexBookingWebhook).toHaveBeenCalledWith(event);
  });

  test("other methods on the webhook path are not found", async () => {
    const response = await handler(buildHttpEvent({ method: "GET", path: "/default/webhooks/channex/bookings" }));

    expect(response.statusCode).toBe(404);
    expect(mockChannelManagementControllerMethods.receiveChannexBookingWebhook).not.toHaveBeenCalled();
  });

  // The webhook exemption must not open any other channel route.
  test("an existing booking route still requires Cognito claims", async () => {
    const response = await handler(
      buildHttpEvent({ method: "POST", path: "/default/integrations/channex/bookings/pull" })
    );

    expect(response.statusCode).toBe(401);
    expect(mockChannelManagementControllerMethods.pullLatestChannexBookings).not.toHaveBeenCalled();
  });

  // #3447 serves Channex message webhooks at /webhooks/channex in UnifiedMessaging; the channel handler
  // must leave that path alone so UnifiedMessaging's own routes handle it.
  test("the shared handler does not claim the message webhook path", async () => {
    const { handleChannelManagementEvent } = require("../.shared/channelManagement/handler/channelManagementHandler.js");

    const response = await handleChannelManagementEvent(
      buildHttpEvent({ method: "POST", path: "/default/webhooks/channex", body: "{}" })
    );

    expect(response).toBeNull();
    expect(mockChannelManagementControllerMethods.receiveChannexBookingWebhook).not.toHaveBeenCalled();
  });

  // The health view shows every Channex account, so only the Channex admin allowlist may read it (#2869, D1).
  test("GET /integrations/channex/health answers an allowlisted admin", async () => {
    mockChannelManagementControllerMethods.getChannexHealth.mockResolvedValue({
      statusCode: 200,
      response: { status: "HEALTHY" },
    });

    const response = await handler(buildHttpEvent({ path: "/default/integrations/channex/health", sub: "host-1" }));

    expect(response.statusCode).toBe(200);
    expect(parseBody(response)).toEqual({ status: "HEALTHY" });
    expect(mockChannelManagementControllerMethods.getChannexHealth).toHaveBeenCalledTimes(1);
  });

  test("GET /integrations/channex/health refuses a signed-in user who is not on the allowlist", async () => {
    const response = await handler(
      buildHttpEvent({ path: "/default/integrations/channex/health", sub: "someone-else" })
    );

    expect(response.statusCode).toBe(403);
    expect(mockChannelManagementControllerMethods.getChannexHealth).not.toHaveBeenCalled();
  });

  test("GET /integrations/channex/health requires Cognito claims", async () => {
    const response = await handler(buildHttpEvent({ path: "/default/integrations/channex/health" }));

    expect(response.statusCode).toBe(401);
    expect(mockChannelManagementControllerMethods.getChannexHealth).not.toHaveBeenCalled();
  });

  // Design note section 6 (#506): host routes, Cognito only, not behind the admin allowlist; each
  // service checks that the listing belongs to the signed-in host.
  test.each([
    ["/default/integrations/channex/host/listings/listing-1/distribution", "turnOnDistribution"],
    ["/default/integrations/channex/host/listings/listing-1/connect-session", "createDistributionConnectSession"],
  ])("POST %s reaches %s for a host who is not an admin, with the signed-in user", async (routePath, method) => {
    mockChannelManagementControllerMethods[method].mockResolvedValue({ statusCode: 200, response: { ok: true } });

    const response = await handler(
      buildHttpEvent({ method: "POST", path: routePath, body: JSON.stringify({ userId: "someone-else" }), sub: "plain-host" })
    );

    expect(response.statusCode).toBe(200);
    const [event] = mockChannelManagementControllerMethods[method].mock.calls[0];
    expect(event.queryStringParameters.userId).toBe("plain-host");
    expect(JSON.parse(event.body).userId).toBe("plain-host");
  });

  test.each([
    ["POST", "/default/integrations/channex/host/listings/listing-1/distribution", "turnOnDistribution"],
    ["POST", "/default/integrations/channex/host/listings/listing-1/connect-session", "createDistributionConnectSession"],
    ["GET", "/default/integrations/channex/host/listings", "listDistributionListings"],
    ["POST", "/default/integrations/channex/host/listings/listing-1/channels/refresh", "refreshDistributionListing"],
    ["POST", "/default/integrations/channex/host/listings/listing-1/channels/c1/disconnect", "disconnectDistributionChannel"],
  ])("%s %s requires Cognito claims", async (httpMethod, routePath, method) => {
    const response = await handler(buildHttpEvent({ method: httpMethod, path: routePath }));

    expect(response.statusCode).toBe(401);
    expect(mockChannelManagementControllerMethods[method]).not.toHaveBeenCalled();
  });

  // The Distribution tab's cards (section 6): the tab opens with the host's listings and reads one
  // listing again after the Channex screen closes. A userId sent by the browser is replaced by the
  // signed-in host, so nobody can read another host's listings.
  test.each([
    ["GET", "/default/integrations/channex/host/listings", "listDistributionListings"],
    ["POST", "/default/integrations/channex/host/listings/listing-1/channels/refresh", "refreshDistributionListing"],
    // Switching an OTA off (D5): the listing in the path lets the service check ownership first.
    ["POST", "/default/integrations/channex/host/listings/listing-1/channels/c1/disconnect", "disconnectDistributionChannel"],
  ])("%s %s reaches %s for a host who is not an admin, as the signed-in host", async (httpMethod, routePath, method) => {
    mockChannelManagementControllerMethods[method].mockResolvedValue({ statusCode: 200, response: { ok: true } });

    const response = await handler(
      buildHttpEvent({ method: httpMethod, path: routePath, query: { userId: "someone-else" }, sub: "plain-host" })
    );

    expect(response.statusCode).toBe(200);
    const [event] = mockChannelManagementControllerMethods[method].mock.calls[0];
    expect(event.queryStringParameters.userId).toBe("plain-host");
  });

  test("GET on a listing's refresh path is not a route", async () => {
    const response = await handler(
      buildHttpEvent({ path: "/default/integrations/channex/host/listings/listing-1/channels/refresh", sub: "plain-host" })
    );

    expect(response.statusCode).toBe(404);
    expect(mockChannelManagementControllerMethods.refreshDistributionListing).not.toHaveBeenCalled();
  });

  test("GET on a channel's disconnect path is not a route", async () => {
    const response = await handler(
      buildHttpEvent({ path: "/default/integrations/channex/host/listings/listing-1/channels/c1/disconnect", sub: "plain-host" })
    );

    expect(response.statusCode).toBe(404);
    expect(mockChannelManagementControllerMethods.disconnectDistributionChannel).not.toHaveBeenCalled();
  });

  test("unsupported channel routes return a clean 404 without invoking polling", async () => {
    const response = await handler(
      buildHttpEvent({
        path: "/default/integrations/channex/unsupported",
      })
    );

    expect(response.statusCode).toBe(404);
    expect(parseBody(response)).toBe("Not Found");
    expect(mockChannelManagementControllerMethods.pollLatestChannexBookings).not.toHaveBeenCalled();
  });
});
const fs = require("node:fs");
const path = require("node:path");
