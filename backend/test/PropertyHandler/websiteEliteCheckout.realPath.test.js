import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Stripe from "stripe";
import { PropertyController } from "../../functions/PropertyHandler/controller/propertyController.js";
import { buildRatePlanStore, planRow } from "./support/ratePlanStore.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

jest.mock("stripe", () => {
  const client = {
    checkout: { sessions: { create: jest.fn() } },
    subscriptions: { retrieve: jest.fn(), update: jest.fn() },
    webhooks: { constructEvent: jest.fn() },
  };
  const StripeClient = jest.fn(() => client);
  StripeClient.client = client;
  return { __esModule: true, default: StripeClient };
});

const CHECKOUT_ON = Object.freeze({
  DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED: "true",
  STRIPE_WEBHOOK_SECRET: "webhook-secret-for-tests",
  STRIPE_SECRET_KEY: "stripe-secret-for-tests",
  DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS: "4300",
  DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID: "price_elite",
  DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL: "https://example.test/plans",
  DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL: "https://example.test/plans",
});
const ALLOWLIST = "DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS";
const NOT_OPEN = "Elite checkout is not open for your account yet.";

const hostUser = (username) => ({
  Username: username,
  UserAttributes: [
    { Name: "custom:group", Value: "Host" },
    { Name: "email", Value: `${username}@example.test` },
  ],
});
const USERS_BY_TOKEN = { "token-host-1": hostUser("host-1"), "token-host-2": hostUser("host-2") };
const HOST_2_PLAN = planRow({ id: "plan-host-2", account_id: "host-2" });

const buildController = () => {
  const controller = new PropertyController();
  controller.authManager.cognitoRepository = {
    getUserByAccessToken: jest.fn(async (token) => {
      if (USERS_BY_TOKEN[token]) return USERS_BY_TOKEN[token];
      throw Object.assign(new Error("Invalid Access Token"), { name: "NotAuthorizedException" });
    }),
  };
  return controller;
};

const call = async (method, token, body) => {
  const controller = buildController();
  const event = { httpMethod: method, headers: { Authorization: token }, body: body && JSON.stringify(body) };
  const response =
    method === "PATCH" ? await controller.changeWebsiteRatePlan(event) : await controller.getWebsiteRatePlan(event);
  return { statusCode: response.statusCode, body: JSON.parse(response.body) };
};

describe("Elite checkout for the accounts on the checkout list", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, ...CHECKOUT_ON };
    delete process.env[ALLOWLIST];
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    Stripe.client.checkout.sessions.create.mockResolvedValue({ id: "cs_1", url: "https://checkout.example.test/cs_1" });
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["only spaces and commas", " , ; "],
  ])("is closed to everyone when the list is %s, on the server as in the plan answer", async (_, list) => {
    if (list !== undefined) process.env[ALLOWLIST] = list;
    const store = buildRatePlanStore({ plans: [planRow(), HOST_2_PLAN] });

    const answer = await call("GET", "token-host-1");
    const change = await call("PATCH", "token-host-1", { plan: "elite" });

    expect(answer.body.checkoutEnabled).toBe(false);
    expect(change).toEqual({ statusCode: 403, body: NOT_OPEN });
    expect(Stripe.client.checkout.sessions.create).not.toHaveBeenCalled();
    expect(store.plans).toEqual([planRow(), HOST_2_PLAN]);
  });

  it("opens only for a listed account, also when the other host sends the listed account in the body", async () => {
    process.env[ALLOWLIST] = "host-9, host-1";
    buildRatePlanStore({ plans: [planRow(), HOST_2_PLAN] });

    const listed = await call("GET", "token-host-1");
    const other = await call("GET", "token-host-2");
    const otherChange = await call("PATCH", "token-host-2", { plan: "elite", accountId: "host-1" });
    const listedChange = await call("PATCH", "token-host-1", { plan: "elite" });

    expect([listed.body.checkoutEnabled, other.body.checkoutEnabled]).toEqual([true, false]);
    expect(otherChange).toEqual({ statusCode: 403, body: NOT_OPEN });
    expect(listedChange.body).toMatchObject({
      action: "checkout_required",
      checkoutUrl: "https://checkout.example.test/cs_1",
    });
    expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ client_reference_id: "host-1" })
    );
  });

  it("asks Stripe for a card payment only, whatever the account's default payment methods are", async () => {
    process.env[ALLOWLIST] = "host-1";
    buildRatePlanStore({ plans: [planRow()] });

    await call("PATCH", "token-host-1", { plan: "elite" });

    expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
    expect(Stripe.client.checkout.sessions.create.mock.calls[0][0].payment_method_types).toEqual(["card"]);
  });

  it("opens for every account with *", async () => {
    process.env[ALLOWLIST] = "*";
    buildRatePlanStore({ plans: [planRow(), HOST_2_PLAN] });

    const change = await call("PATCH", "token-host-2", { plan: "elite" });

    expect(change.body).toMatchObject({ action: "checkout_required" });
  });

  it("stays closed for a listed account while the checkout itself is off", async () => {
    process.env[ALLOWLIST] = "*";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED = "false";
    buildRatePlanStore({ plans: [planRow()] });

    const answer = await call("GET", "token-host-1");
    const change = await call("PATCH", "token-host-1", { plan: "elite" });

    expect(answer.body.checkoutEnabled).toBe(false);
    expect(change.statusCode).toBe(503);
    expect(Stripe.client.checkout.sessions.create).not.toHaveBeenCalled();
  });
});
