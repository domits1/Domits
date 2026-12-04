import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Stripe from "stripe";
import { PropertyController } from "../../functions/PropertyHandler/controller/propertyController.js";
import { buildRatePlanStore, planRow } from "./support/ratePlanStore.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

jest.mock("stripe", () => {
  const client = { billingPortal: { sessions: { create: jest.fn() } } };
  const StripeClient = jest.fn(() => client);
  StripeClient.client = client;
  return { __esModule: true, default: StripeClient };
});

const RETURN_URL = "https://www.example.test/hostdashboard/settings/rate-plans/direct-booking-website";
const PORTAL_URL = "https://billing.stripe.example.test/session/bps_1";
const NO_BILLING_ACCOUNT = "There is no billing account for your website plan yet.";

const user = (username, group = "Host") => ({
  Username: username,
  UserAttributes: [
    { Name: "custom:group", Value: group },
    { Name: "email", Value: `${username}@example.test` },
  ],
});
const USERS_BY_TOKEN = {
  "token-host-1": user("host-1"),
  "token-host-2": user("host-2"),
  "token-guest": user("guest-1", "Traveler"),
};
const PAST_DUE_ELITE = planRow({
  id: "plan-past-due",
  plan: "elite",
  price_cents: 4300,
  status: "PAST_DUE",
  stripe_customer_id: "cus_host_1",
  stripe_subscription_id: "sub_1",
});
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

const openPortal = async (token, body = { action: "billing_portal" }) => {
  const response = await buildController().changeWebsiteRatePlan({
    httpMethod: "PATCH",
    headers: { Authorization: token },
    body: JSON.stringify(body),
  });
  return { statusCode: response.statusCode, body: JSON.parse(response.body) };
};

const readPlan = async (token) => {
  const response = await buildController().getWebsiteRatePlan({ httpMethod: "GET", headers: { Authorization: token } });
  return JSON.parse(response.body);
};

describe("Manage billing on the real call path", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      STRIPE_SECRET_KEY: "stripe-secret-for-tests",
      DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL: RETURN_URL,
    };
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    Stripe.client.billingPortal.sessions.create.mockResolvedValue({ id: "bps_1", url: PORTAL_URL });
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it("opens a portal session for the customer of the host's own plan with the plan page as return address", async () => {
    const store = buildRatePlanStore({ plans: [PAST_DUE_ELITE, HOST_2_PLAN] });

    const response = await openPortal("token-host-1", {
      action: "billing_portal",
      customerId: "cus_someone_else",
      returnUrl: "https://evil.example.test",
    });

    expect(response).toEqual({ statusCode: 200, body: { action: "billing_portal", url: PORTAL_URL } });
    expect(Stripe.client.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: "cus_host_1",
      return_url: RETURN_URL,
    });
    expect(store.plans).toEqual([PAST_DUE_ELITE, HOST_2_PLAN]);
  });

  it("keeps Manage billing on the Essentials plan that follows an Elite whose period ended before its cancellation arrived", async () => {
    const ended = { ...PAST_DUE_ELITE, status: "ACTIVE", effective_until: new Date(Date.now() - 86400000) };
    buildRatePlanStore({ plans: [ended] });

    const plan = await readPlan("token-host-1");
    const response = await openPortal("token-host-1");

    expect(plan).toMatchObject({ plan: "essentials", billingPortalAvailable: true });
    expect(response.statusCode).toBe(200);
    expect(Stripe.client.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: "cus_host_1",
      return_url: RETURN_URL,
    });
  });

  it("never opens another host's billing, even when the request names that host's customer", async () => {
    buildRatePlanStore({ plans: [PAST_DUE_ELITE, HOST_2_PLAN] });

    const response = await openPortal("token-host-2", { action: "billing_portal", customerId: "cus_host_1" });

    expect(response).toEqual({ statusCode: 409, body: NO_BILLING_ACCOUNT });
    expect(Stripe.client.billingPortal.sessions.create).not.toHaveBeenCalled();
  });

  it("answers 503 without calling Stripe while the return address is not set", async () => {
    delete process.env.DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL;
    buildRatePlanStore({ plans: [PAST_DUE_ELITE] });

    const response = await openPortal("token-host-1");

    expect(response).toEqual({
      statusCode: 503,
      body: "Billing management is not set up yet. Please try again later.",
    });
    expect(Stripe.client.billingPortal.sessions.create).not.toHaveBeenCalled();
  });

  it("answers 502 without Stripe details when Stripe refuses, for example before the portal is set up in Stripe", async () => {
    buildRatePlanStore({ plans: [PAST_DUE_ELITE] });
    Stripe.client.billingPortal.sessions.create.mockRejectedValue(
      Object.assign(
        new Error("No configuration provided and your live mode default configuration has not been created."),
        {
          type: "StripeInvalidRequestError",
          statusCode: 400,
        }
      )
    );

    const response = await openPortal("token-host-1");

    expect(response).toEqual({
      statusCode: 502,
      body: "We could not open billing management with Stripe. Please try again in a moment.",
    });
    expect(console.error).toHaveBeenCalledWith(
      "Website billing portal could not be opened.",
      expect.objectContaining({ accountId: "host-1", type: "StripeInvalidRequestError" })
    );
  });

  it("refuses an action it does not know and a user who is not a host", async () => {
    buildRatePlanStore({ plans: [PAST_DUE_ELITE] });

    const unknown = await openPortal("token-host-1", { action: "refund" });
    const guest = await openPortal("token-guest");

    expect(unknown).toEqual({ statusCode: 400, body: "Unsupported website plan action." });
    expect(guest.statusCode).toBe(403);
    expect(Stripe.client.billingPortal.sessions.create).not.toHaveBeenCalled();
  });

  it("gives two clicks at the same moment each their own session and writes no plan", async () => {
    const store = buildRatePlanStore({ plans: [PAST_DUE_ELITE] });

    const responses = await Promise.all([openPortal("token-host-1"), openPortal("token-host-1")]);

    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(store.plans).toEqual([PAST_DUE_ELITE]);
  });

  it.each([
    ["a host with a Stripe customer while the return address is set", PAST_DUE_ELITE, RETURN_URL, true],
    ["a host with a Stripe customer while the return address is not set", PAST_DUE_ELITE, undefined, false],
    ["a host without a Stripe customer", planRow(), RETURN_URL, false],
  ])("tells the page whether billing can be managed for %s", async (_, row, returnUrl, available) => {
    if (returnUrl === undefined) delete process.env.DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL;
    buildRatePlanStore({ plans: [row] });

    const plan = await readPlan("token-host-1");

    expect(plan.billingPortalAvailable).toBe(available);
  });
});
