import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Stripe from "stripe";
import { PropertyController } from "../../functions/PropertyHandler/controller/propertyController.js";
import { buildRatePlanStore, planRow } from "./support/ratePlanStore.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

jest.mock("stripe", () => {
  const fake = {};
  const reset = () =>
    Object.assign(fake, {
      customers: [],
      sessions: [],
      subscriptions: [],
      taxRates: { txr_vat: { id: "txr_vat", active: true, inclusive: false, percentage: 21 } },
      failures: new Map(),
      idempotency: new Map(),
      sequence: 0,
      clock: 1900000000,
      heldCreates: 0,
      waiting: [],
    });
  const step = async (name) => {
    await Promise.resolve();
    const failure = fake.failures.get(name);
    if (failure) throw failure;
  };
  const nextId = (prefix) => `${prefix}_${(fake.sequence += 1)}`;
  const holdCreate = () =>
    fake.heldCreates === 0
      ? Promise.resolve()
      : new Promise((release) => {
          fake.waiting.push(release);
          if (fake.waiting.length < fake.heldCreates) return;
          fake.heldCreates = 0;
          fake.waiting.splice(0).forEach((go) => go());
        });
  const client = {
    customers: {
      search: jest.fn(async ({ query }) => {
        await step("customers.search");
        const accountId = /:'(.*)'$/.exec(query)?.[1];
        return {
          data: fake.customers.filter(
            (customer) => customer.searchable && customer.metadata.domitsWebsiteAccountId === accountId
          ),
        };
      }),
      create: jest.fn(async (params, options) => {
        await step("customers.create");
        const key = options?.idempotencyKey;
        if (key && fake.idempotency.has(key)) return fake.idempotency.get(key);
        const customer = { id: nextId("cus"), email: params.email, metadata: params.metadata, searchable: false };
        fake.customers.push(customer);
        if (key) fake.idempotency.set(key, customer);
        return customer;
      }),
      retrieve: jest.fn(async (id) => fake.customers.find((customer) => customer.id === id) ?? { id, metadata: {} }),
    },
    subscriptions: {
      list: jest.fn(async ({ customer, limit, starting_after: after }) => {
        await step("subscriptions.list");
        const all = fake.subscriptions.filter((subscription) => subscription.customer === customer);
        const start = after ? all.findIndex((subscription) => subscription.id === after) + 1 : 0;
        return { data: all.slice(start, start + limit), has_more: start + limit < all.length };
      }),
      retrieve: jest.fn(),
      update: jest.fn(),
    },
    checkout: {
      sessions: {
        create: jest.fn(async (params, options) => {
          await step("checkout.sessions.create");
          await holdCreate();
          const key = options?.idempotencyKey;
          const sent = JSON.stringify(params);
          const earlier = key && fake.idempotency.get(key);
          if (earlier && earlier.sent !== sent) {
            throw Object.assign(new Error("Keys for idempotent requests can only be used with the same parameters."), {
              type: "StripeIdempotencyError",
            });
          }
          if (earlier) return earlier.session;
          const id = nextId("cs");
          const session = {
            id,
            url: `https://checkout.example.test/${id}`,
            status: "open",
            created: (fake.clock += 1),
            customer: params.customer,
            metadata: params.metadata,
          };
          fake.sessions.push(session);
          if (key) fake.idempotency.set(key, { sent, session });
          return session;
        }),
        list: jest.fn(async ({ customer, status }) => {
          await step("checkout.sessions.list");
          return {
            data: fake.sessions.filter((session) => session.customer === customer && session.status === status),
          };
        }),
        expire: jest.fn(async (id) => {
          await step("checkout.sessions.expire");
          const session = fake.sessions.find((candidate) => candidate.id === id);
          session.status = "expired";
          return session;
        }),
      },
    },
    taxRates: {
      retrieve: jest.fn(async (id) => {
        await step("taxRates.retrieve");
        return fake.taxRates[id];
      }),
    },
    webhooks: { constructEvent: jest.fn() },
  };
  reset();
  const StripeClient = jest.fn(() => client);
  StripeClient.client = client;
  StripeClient.fake = fake;
  StripeClient.resetFake = reset;
  return { __esModule: true, default: StripeClient };
});

const CHECKOUT_ON = Object.freeze({
  DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED: "true",
  STRIPE_WEBHOOK_SECRET: "webhook-secret-for-tests",
  STRIPE_SECRET_KEY: "stripe-secret-for-tests",
  DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS: "4300",
  DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID: "price_elite",
  DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID: "txr_vat",
  DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL: "https://example.test/plans",
  DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL: "https://example.test/plans",
});
const ALLOWLIST = "DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS";
const NOT_OPEN = "Elite checkout is not open for your account yet.";
const ALREADY_SUBSCRIBED =
  "You already have an Elite subscription. It can take a minute before it shows here, so refresh this page instead of paying again.";
const UNAVAILABLE = "We could not start the checkout with Stripe. Please try again in a moment.";

const hostUser = (username) => ({
  Username: username,
  UserAttributes: [
    { Name: "custom:group", Value: "Host" },
    { Name: "email", Value: `${username}@example.test` },
  ],
});
const USERS_BY_TOKEN = { "token-host-1": hostUser("host-1"), "token-host-2": hostUser("host-2") };
const HOST_2_PLAN = planRow({ id: "plan-host-2", account_id: "host-2" });
const stripeError = (message) => Object.assign(new Error(message), { type: "StripeAPIError", statusCode: 500 });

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

const startElite = (token = "token-host-1") => call("PATCH", token, { plan: "elite" });
const openSessions = () => Stripe.fake.sessions.filter((session) => session.status === "open");
const customerOf = (accountId) =>
  Stripe.fake.customers.find((customer) => customer.metadata.domitsWebsiteAccountId === accountId);
const subscribe = (customer, status) =>
  Stripe.fake.subscriptions.push({ id: `sub_${status}`, customer: customer.id, status, metadata: { plan: "elite" } });
const ELITE = { accountId: "host-1", plan: "elite", taxRateId: "txr_vat" };
const closeSessions = (status) => Stripe.fake.sessions.forEach((session) => Object.assign(session, { status }));

describe("Elite checkout on the real call path", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv, ...CHECKOUT_ON };
    delete process.env[ALLOWLIST];
    Stripe.resetFake();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  describe("the checkout list", () => {
    it.each([
      ["missing", undefined],
      ["empty", ""],
      ["only spaces and commas", " , ; "],
    ])("is closed to everyone when the list is %s, on the server as in the plan answer", async (_, list) => {
      if (list !== undefined) process.env[ALLOWLIST] = list;
      const store = buildRatePlanStore({ plans: [planRow(), HOST_2_PLAN] });

      const answer = await call("GET", "token-host-1");
      const change = await startElite();

      expect(answer.body.checkoutEnabled).toBe(false);
      expect(change).toEqual({ statusCode: 403, body: NOT_OPEN });
      expect(Stripe).not.toHaveBeenCalled();
      expect(store.plans).toEqual([planRow(), HOST_2_PLAN]);
    });

    it("opens only for a listed account, also when the other host sends the listed account in the body", async () => {
      process.env[ALLOWLIST] = "host-9, host-1";
      buildRatePlanStore({ plans: [planRow(), HOST_2_PLAN] });

      const listed = await call("GET", "token-host-1");
      const other = await call("GET", "token-host-2");
      const otherChange = await call("PATCH", "token-host-2", { plan: "elite", accountId: "host-1" });
      const listedChange = await startElite();

      expect([listed.body.checkoutEnabled, other.body.checkoutEnabled]).toEqual([true, false]);
      expect(otherChange).toEqual({ statusCode: 403, body: NOT_OPEN });
      expect(listedChange.body).toMatchObject({ action: "checkout_required", checkoutUrl: openSessions()[0].url });
      expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
      expect(Stripe.client.checkout.sessions.create.mock.calls[0][0]).toMatchObject({
        client_reference_id: "host-1",
        customer: customerOf("host-1").id,
        metadata: { accountId: "host-1", plan: "elite" },
      });
    });

    it("opens for every account with *", async () => {
      process.env[ALLOWLIST] = "*";
      buildRatePlanStore({ plans: [planRow(), HOST_2_PLAN] });

      const change = await startElite("token-host-2");

      expect(change.body).toMatchObject({ action: "checkout_required" });
    });

    it("stays closed for a listed account while the checkout itself is off", async () => {
      process.env[ALLOWLIST] = "*";
      process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED = "false";
      buildRatePlanStore({ plans: [planRow()] });

      const answer = await call("GET", "token-host-1");
      const change = await startElite();

      expect(answer.body.checkoutEnabled).toBe(false);
      expect(change.statusCode).toBe(503);
      expect(Stripe).not.toHaveBeenCalled();
    });
  });

  describe("one checkout per host", () => {
    beforeEach(() => {
      process.env[ALLOWLIST] = "*";
      jest.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 4, 12));
    });

    it("asks Stripe for a card payment only, whatever the account's default payment methods are", async () => {
      buildRatePlanStore({ plans: [planRow()] });

      await startElite();

      expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
      expect(Stripe.client.checkout.sessions.create.mock.calls[0][0].payment_method_types).toEqual(["card"]);
    });

    it("asks Stripe for the VAT tax rate on the Elite line item of the checkout session", async () => {
      buildRatePlanStore({ plans: [planRow()] });

      await startElite();

      expect(Stripe.client.checkout.sessions.create.mock.calls[0][0].line_items).toEqual([
        { price: "price_elite", quantity: 1, tax_rates: ["txr_vat"] },
      ]);
    });

    it.each([
      ["included in the price", { inclusive: true }],
      ["archived", { active: false }],
      ["0%", { percentage: 0 }],
      ["9% instead of 21%", { percentage: 9 }],
    ])("refuses with 503 and creates nothing in Stripe when the tax rate is %s", async (_, change) => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      Object.assign(Stripe.fake.taxRates.txr_vat, change);

      const response = await startElite();

      expect(response).toEqual({ statusCode: 503, body: "Elite checkout is not fully configured yet." });
      expect(Stripe.client.customers.create).not.toHaveBeenCalled();
      expect(Stripe.client.checkout.sessions.create).not.toHaveBeenCalled();
      expect(store.plans).toEqual([planRow()]);
    });

    it("never sends the host to an open session made without the VAT tax rate, and expires it", async () => {
      buildRatePlanStore({ plans: [planRow({ stripe_customer_id: "cus_known" })] });
      const beforeVat = { accountId: "host-1", plan: "elite" };
      Stripe.fake.sessions.push({
        id: "cs_old",
        url: "cs_old",
        status: "open",
        customer: "cus_known",
        metadata: beforeVat,
      });

      const response = await startElite();

      expect(response.body.checkoutUrl).not.toBe("cs_old");
      expect(Stripe.fake.sessions.find((session) => session.id === "cs_old").status).toBe("expired");
      expect(openSessions().map((session) => session.metadata.taxRateId)).toEqual(["txr_vat"]);
    });

    it("starts a session with a new tax rate in the same ten minutes as one with the old rate", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      Stripe.fake.taxRates.txr_vat_new = { id: "txr_vat_new", active: true, inclusive: false, percentage: 21 };
      await startElite();
      process.env.DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID = "txr_vat_new";

      const response = await startElite();

      expect(response.statusCode).not.toBe(502);
      expect(openSessions().map((session) => session.metadata.taxRateId)).toEqual(["txr_vat_new"]);
      expect(response.body).toMatchObject({ action: "checkout_required", checkoutUrl: openSessions()[0].url });
      expect(Stripe.fake.sessions.map((session) => session.status)).toEqual(["expired", "open"]);
    });

    it("answers 502 and makes no second payable session when the session without VAT can't be expired", async () => {
      const store = buildRatePlanStore({ plans: [planRow({ stripe_customer_id: "cus_known" })] });
      const beforeVat = { accountId: "host-1", plan: "elite" };
      Stripe.fake.sessions.push({
        id: "cs_old",
        url: "cs_old",
        status: "open",
        customer: "cus_known",
        metadata: beforeVat,
      });
      Stripe.fake.failures.set("checkout.sessions.expire", stripeError("Stripe is down"));

      const response = await startElite();

      expect(response).toEqual({ statusCode: 502, body: UNAVAILABLE });
      expect(Stripe.client.checkout.sessions.create).not.toHaveBeenCalled();
      expect(openSessions().map((session) => session.id)).toEqual(["cs_old"]);
      expect(store.plans).toEqual([planRow({ stripe_customer_id: "cus_known" })]);
      expect(console.error).toHaveBeenCalledWith(
        "Website Elite checkout: a Stripe call failed.",
        expect.objectContaining({ accountId: "host-1" })
      );
    });

    it("creates one Stripe customer for the account and finds it again by search the next time", async () => {
      buildRatePlanStore({ plans: [planRow()] });

      await startElite();
      closeSessions("expired");
      Stripe.fake.idempotency.clear();
      Stripe.fake.customers.forEach((customer) => Object.assign(customer, { searchable: true }));
      await startElite();

      expect(Stripe.fake.customers).toHaveLength(1);
      expect(Stripe.client.customers.search.mock.calls[1][0].query).toBe("metadata['domitsWebsiteAccountId']:'host-1'");
      expect(Stripe.client.checkout.sessions.create.mock.calls.map(([params]) => params.customer)).toEqual([
        customerOf("host-1").id,
        customerOf("host-1").id,
      ]);
    });

    it("uses the customer of the account's own plan row and never searches or creates one", async () => {
      buildRatePlanStore({ plans: [planRow({ stripe_customer_id: "cus_known" }), HOST_2_PLAN] });

      await startElite();

      expect(Stripe.client.customers.search).not.toHaveBeenCalled();
      expect(Stripe.client.customers.create).not.toHaveBeenCalled();
      expect(Stripe.client.checkout.sessions.create.mock.calls[0][0].customer).toBe("cus_known");
    });

    it("sends the host back to the session opened before instead of making a new one", async () => {
      buildRatePlanStore({ plans: [planRow()] });

      const first = await startElite();
      const second = await startElite();

      expect(second.body.checkoutUrl).toBe(first.body.checkoutUrl);
      expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
      expect(openSessions()).toHaveLength(1);
    });

    it("gives two tabs at the same moment one session, also when the open sessions can't be read afterwards", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      Stripe.fake.heldCreates = 2;
      Stripe.fake.failures.set("checkout.sessions.list", stripeError("Stripe is down"));
      const emptyList = async () => ({ data: [] });
      Stripe.client.checkout.sessions.list.mockImplementationOnce(emptyList).mockImplementationOnce(emptyList);

      const [left, right] = await Promise.all([startElite(), startElite()]);

      expect(left.body.checkoutUrl).toBe(right.body.checkoutUrl);
      expect(Stripe.fake.customers).toHaveLength(1);
      expect(Stripe.fake.sessions).toHaveLength(1);
    });

    it("gives a second tab the same customer and session across a ten-minute boundary", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      Date.now.mockReturnValue(Date.UTC(2026, 11, 4, 12, 9, 59));
      const first = await startElite();
      Date.now.mockReturnValue(Date.UTC(2026, 11, 4, 12, 10, 1));

      const second = await startElite();

      expect(Stripe.fake.customers).toHaveLength(1);
      expect(second.body.checkoutUrl).toBe(first.body.checkoutUrl);
    });

    it("gives the second tab the first session when that one is paid after both of its Stripe reads", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      const first = await startElite();
      Stripe.client.subscriptions.list.mockImplementationOnce(async () => {
        closeSessions("complete");
        return { data: [] };
      });

      const second = await startElite();

      expect(second.body.checkoutUrl).toBe(first.body.checkoutUrl);
      expect(Stripe.fake.sessions).toHaveLength(1);
    });

    it("refuses a tab in a new ten minutes when the first tab pays between its two Stripe reads", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      await startElite();
      Date.now.mockReturnValue(Date.UTC(2026, 11, 4, 12, 20));
      let paid = false;
      const payAfter = (read) => async (params) => {
        const answer = await read(params);
        if (!paid) {
          paid = true;
          subscribe(customerOf("host-1"), "active");
          closeSessions("complete");
        }
        return answer;
      };
      const { subscriptions, checkout } = Stripe.client;
      subscriptions.list.mockImplementationOnce(payAfter(subscriptions.list.getMockImplementation()));
      checkout.sessions.list.mockImplementationOnce(payAfter(checkout.sessions.list.getMockImplementation()));

      const second = await startElite();

      expect(second).toEqual({ statusCode: 409, body: ALREADY_SUBSCRIBED });
      expect(Stripe.fake.sessions).toHaveLength(1);
    });

    it.each(["active", "trialing", "past_due", "unpaid", "incomplete", "paused"])(
      "refuses a second checkout while Stripe already has a %s subscription that the plan does not show yet",
      async (status) => {
        const store = buildRatePlanStore({ plans: [planRow()] });
        await startElite();
        subscribe(customerOf("host-1"), status);
        closeSessions("complete");

        const again = await startElite();

        expect(again).toEqual({ statusCode: 409, body: ALREADY_SUBSCRIBED });
        expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(1);
        expect(store.plans).toEqual([planRow()]);
      }
    );

    it("refuses a second checkout when the current subscription is after the first 100", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      await startElite();
      const old = (index) => ({ id: `sub_old_${index}`, customer: customerOf("host-1").id, status: "canceled" });
      Stripe.fake.subscriptions.push(...Array.from({ length: 100 }, (_, index) => old(index)));
      subscribe(customerOf("host-1"), "active");
      closeSessions("complete");

      expect(await startElite()).toEqual({ statusCode: 409, body: ALREADY_SUBSCRIBED });
    });

    it.each(["canceled", "incomplete_expired"])("starts a new checkout after a %s subscription", async (status) => {
      buildRatePlanStore({ plans: [planRow()] });
      await startElite();
      subscribe(customerOf("host-1"), status);
      closeSessions("expired");
      Date.now.mockReturnValue(Date.UTC(2026, 11, 4, 13));
      Stripe.fake.customers.forEach((customer) => Object.assign(customer, { searchable: true }));

      const again = await startElite();

      expect(again.body).toMatchObject({ action: "checkout_required", checkoutUrl: openSessions()[0].url });
      expect(Stripe.client.checkout.sessions.create).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["the tax rate read", "taxRates.retrieve"],
      ["the customer search", "customers.search"],
      ["the customer creation", "customers.create"],
      ["the subscription list", "subscriptions.list"],
      ["the open session list", "checkout.sessions.list"],
      ["the session creation", "checkout.sessions.create"],
    ])("answers 502 without Stripe details and writes no plan when %s fails", async (_, failing) => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      Stripe.fake.failures.set(failing, stripeError("Invalid API Key provided: sk_live_****"));

      const response = await startElite();

      expect(response).toEqual({ statusCode: 502, body: UNAVAILABLE });
      expect(openSessions()).toHaveLength(0);
      expect(store.plans).toEqual([planRow()]);
      expect(console.error).toHaveBeenCalledWith(
        "Website Elite checkout: a Stripe call failed.",
        expect.objectContaining({ accountId: "host-1" })
      );
    });

    it("still sends the host to the session it made when the open sessions can't be read afterwards", async () => {
      buildRatePlanStore({ plans: [planRow()] });
      Stripe.client.checkout.sessions.list
        .mockImplementationOnce(async () => ({ data: [] }))
        .mockImplementationOnce(async () => {
          throw stripeError("Stripe is down");
        });

      const response = await startElite();

      expect(response.body).toMatchObject({ action: "checkout_required", checkoutUrl: openSessions()[0].url });
    });

    it("keeps the oldest of two open sessions from two windows when the extra one can't be expired, and logs it", async () => {
      buildRatePlanStore({ plans: [planRow({ stripe_customer_id: "cus_known" })] });
      const open = (id, created) => ({ id, url: id, status: "open", created, customer: "cus_known", metadata: ELITE });
      Stripe.fake.sessions.push(open("cs_old", 1), open("cs_new", 2));
      Stripe.fake.failures.set("checkout.sessions.expire", stripeError("Stripe is down"));

      const response = await startElite();

      expect(response.body.checkoutUrl).toBe("cs_old");
      expect(console.error).toHaveBeenCalledWith(
        "Website Elite checkout: an extra open session could not be expired.",
        expect.objectContaining({ accountId: "host-1", sessionId: "cs_new" })
      );
    });

    it("shows no Elite upgrade on the plan answer while the VAT tax rate setting is empty", async () => {
      process.env.DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID = " ";
      buildRatePlanStore({ plans: [planRow()] });

      const answer = await call("GET", "token-host-1");

      expect(answer.body.checkoutEnabled).toBe(false);
      expect(Stripe).not.toHaveBeenCalled();
    });

    it.each(["DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL", "DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID"])(
      "refuses with 503 before any Stripe call when %s is missing",
      async (variable) => {
        delete process.env[variable];
        buildRatePlanStore({ plans: [planRow()] });

        const response = await startElite();

        expect(response).toEqual({ statusCode: 503, body: "Elite checkout is not fully configured yet." });
        expect(Stripe).not.toHaveBeenCalled();
      }
    );
  });

  describe("a second subscription in the webhook", () => {
    const PERIOD_START = 1893456000;
    const PAID = planRow({
      id: "plan-paid",
      plan: "elite",
      price_cents: 4300,
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_first",
    });
    const liveSubscription = (id, status) => ({
      id,
      status,
      customer: "cus_1",
      cancel_at_period_end: false,
      metadata: { accountId: "host-1", plan: "elite" },
      items: {
        data: [
          {
            price: { id: "price_elite" },
            current_period_start: PERIOD_START,
            current_period_end: PERIOD_START + 2592000,
          },
        ],
      },
    });
    const paidCheckout = (subscriptionId) => ({
      type: "checkout.session.completed",
      data: {
        object: {
          mode: "subscription",
          payment_status: "paid",
          subscription: subscriptionId,
          customer: "cus_1",
          metadata: { accountId: "host-1", plan: "elite" },
        },
      },
    });
    const deliver = async (event) => {
      Stripe.client.webhooks.constructEvent.mockReturnValueOnce(event);
      const response = await buildController().handleWebsiteRatePlanWebhook({
        httpMethod: "POST",
        headers: { "Stripe-Signature": "t=1,v1=signature" },
        body: "{}",
      });
      return response.statusCode;
    };
    const liveStatuses = (statuses) =>
      Stripe.client.subscriptions.retrieve.mockImplementation(async (id) => {
        if (!statuses[id]) throw stripeError(`No such subscription: ${id}`);
        return liveSubscription(id, statuses[id]);
      });
    const currentRows = (store) => store.plans.filter((row) => ["ACTIVE", "PAST_DUE", "TRIALING"].includes(row.status));

    beforeEach(() => {
      Stripe.fake.customers.push({ id: "cus_1", metadata: { domitsWebsiteAccountId: "host-1" }, searchable: true });
    });

    it("keeps the first paid Elite, does not activate the second subscription and logs both", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      liveStatuses({ sub_first: "active", sub_second: "active" });

      const statusCode = await deliver(paidCheckout("sub_second"));

      expect(statusCode).toBe(200);
      expect(store.plans).toEqual([PAID]);
      expect(console.error).toHaveBeenCalledWith(
        "Website Elite: a second subscription for one account was not activated.",
        {
          accountId: "host-1",
          subscriptionId: "sub_second",
          keptSubscriptionId: "sub_first",
        }
      );
      expect(Stripe.client.subscriptions.update).not.toHaveBeenCalled();
    });

    it("keeps the first paid Elite when it is saved after the second one checked and before it writes", async () => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      liveStatuses({ sub_first: "active", sub_second: "active" });
      store.beforeNextTransaction = (plans) => plans.splice(0, 1, planRow({ status: "EXPIRED" }), PAID);

      const statusCode = await deliver(paidCheckout("sub_second"));

      expect(statusCode).toBe(200);
      expect(currentRows(store)).toEqual([PAID]);
      expect(console.error).toHaveBeenCalledWith(
        "Website Elite: a second subscription for one account was not activated.",
        { accountId: "host-1", subscriptionId: "sub_second", keptSubscriptionId: "sub_first" }
      );
    });

    it("activates the new subscription when Stripe already ended the one the plan still shows", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      liveStatuses({ sub_first: "canceled", sub_second: "active" });

      const statusCode = await deliver(paidCheckout("sub_second"));

      expect(statusCode).toBe(200);
      expect(currentRows(store)).toEqual([
        expect.objectContaining({ plan: "elite", stripe_subscription_id: "sub_second" }),
      ]);
      expect(store.plans.find((row) => row.id === "plan-paid").status).toBe("EXPIRED");
    });

    it("answers an error so Stripe retries, and writes nothing, when the kept subscription can't be read", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      liveStatuses({ sub_second: "active" });

      const statusCode = await deliver(paidCheckout("sub_second"));

      expect(statusCode).toBeGreaterThanOrEqual(400);
      expect(store.plans).toEqual([PAID]);
    });

    it("keeps one paid Elite when two subscriptions of one host arrive at the same moment", async () => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      liveStatuses({ sub_first: "active", sub_second: "active" });
      store.holdCommitsUntil(2);

      const firstRound = await Promise.all([deliver(paidCheckout("sub_first")), deliver(paidCheckout("sub_second"))]);
      const failed = firstRound[0] === 200 ? "sub_second" : "sub_first";
      const retried = await deliver(paidCheckout(failed));

      expect([...firstRound].sort()).toEqual([200, expect.any(Number)]);
      expect(firstRound.filter((statusCode) => statusCode === 200)).toHaveLength(1);
      expect(retried).toBe(200);
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "elite" })]);
      expect(console.error).toHaveBeenCalledWith(
        "Website Elite: a second subscription for one account was not activated.",
        expect.objectContaining({ subscriptionId: failed })
      );
    });
  });
});
