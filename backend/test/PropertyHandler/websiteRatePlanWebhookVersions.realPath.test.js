import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import Stripe from "stripe";
import { PropertyController } from "../../functions/PropertyHandler/controller/propertyController.js";
import { buildRatePlanStore, conflictError, planRow } from "./support/ratePlanStore.js";

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

jest.mock("stripe", () => {
  const actual = jest.requireActual("stripe");
  const RealStripe = actual.default || actual;
  const retrieve = jest.fn();
  const customerRetrieve = jest.fn();
  const StripeClient = jest.fn((key) => {
    const client = new RealStripe(key);
    client.subscriptions.retrieve = retrieve;
    client.customers.retrieve = customerRetrieve;
    return client;
  });
  StripeClient.retrieve = retrieve;
  StripeClient.customerRetrieve = customerRetrieve;
  StripeClient.signer = new RealStripe("sk_test_signer");
  return { __esModule: true, default: StripeClient };
});

const WEBHOOK_SECRET = "whsec_webhook_secret_for_tests";
const NOW = Math.floor(Date.now() / 1000);
const STALE = { start: NOW - 40 * 86400, end: NOW - 10 * 86400 };
const LIVE = { start: NOW - 86400, end: NOW + 29 * 86400, endedAt: NOW - 3600 };
const VERSIONS = ["2023-10-16", "2025-04-30.basil"];
const CURRENT = new Set(["ACTIVE", "PAST_DUE", "TRIALING"]);
const PAID = planRow({
  id: "plan-paid",
  plan: "elite",
  price_cents: 4300,
  stripe_customer_id: "cus_1",
  stripe_subscription_id: "sub_1",
  effective_from: new Date(LIVE.start * 1000),
});

const staleSubscription = (version, status) => ({
  id: "sub_1",
  object: "subscription",
  status,
  customer: "cus_1",
  cancel_at_period_end: false,
  metadata: { accountId: "host-1", plan: "elite" },
  ...(version === "2023-10-16"
    ? { current_period_start: STALE.start, current_period_end: STALE.end }
    : {
        items: {
          object: "list",
          data: [{ id: "si_1", current_period_start: STALE.start, current_period_end: STALE.end }],
        },
      }),
});

const failedInvoice = (version) => ({
  id: "in_1",
  object: "invoice",
  customer: "cus_1",
  status: "open",
  ...(version === "2023-10-16"
    ? { subscription: "sub_1" }
    : { parent: { type: "subscription_details", subscription_details: { subscription: "sub_1", metadata: {} } } }),
});

const paidSession = {
  id: "cs_1",
  object: "checkout.session",
  mode: "subscription",
  payment_status: "paid",
  status: "complete",
  subscription: "sub_1",
  customer: "cus_1",
  metadata: { accountId: "host-1", plan: "elite" },
};

const eventOf = (type, version, object) => ({
  id: `evt_${type}`,
  object: "event",
  api_version: version,
  created: NOW,
  type,
  data: { object },
});

const liveSubscription = (overrides = {}) => ({
  id: "sub_1",
  object: "subscription",
  status: "active",
  customer: "cus_1",
  cancel_at_period_end: false,
  ended_at: null,
  metadata: { accountId: "host-1", plan: "elite" },
  items: {
    object: "list",
    data: [
      { id: "si_1", price: { id: "price_elite" }, current_period_start: LIVE.start, current_period_end: LIVE.end },
    ],
  },
  ...overrides,
});

const deliver = async (event, { secret = WEBHOOK_SECRET, base64 = false } = {}) => {
  const payload = JSON.stringify(event);
  const header = Stripe.signer.webhooks.generateTestHeaderString({ payload, secret });
  const response = await new PropertyController().handleWebsiteRatePlanWebhook({
    httpMethod: "POST",
    headers: { "Stripe-Signature": header },
    body: base64 ? Buffer.from(payload).toString("base64") : payload,
    isBase64Encoded: base64,
  });
  return response.statusCode;
};

const currentRows = (store) => store.plans.filter((row) => CURRENT.has(row.status));

describe("the website plan webhook, whatever the API version of the endpoint", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      STRIPE_SECRET_KEY: "sk_test_for_tests",
      STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
      DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS: "4300",
      DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID: "price_elite",
    };
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    Stripe.retrieve.mockResolvedValue(liveSubscription());
    Stripe.customerRetrieve.mockImplementation(async (id) => ({
      id,
      object: "customer",
      metadata: { domitsWebsiteAccountId: id === "cus_1" ? "host-1" : "host-2" },
    }));
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  describe.each(VERSIONS)("on API version %s", (version) => {
    it("activates Elite from the live subscription after checkout.session.completed", async () => {
      const store = buildRatePlanStore({ plans: [planRow()] });

      const statusCode = await deliver(eventOf("checkout.session.completed", version, paidSession));

      expect(statusCode).toBe(200);
      expect(Stripe.retrieve).toHaveBeenCalledWith("sub_1");
      expect(currentRows(store)).toEqual([
        expect.objectContaining({
          plan: "elite",
          status: "ACTIVE",
          stripe_subscription_id: "sub_1",
          stripe_customer_id: "cus_1",
          effective_from: new Date(LIVE.start * 1000),
        }),
      ]);
    });

    it("does not activate Elite for a paid checkout whose live subscription is still incomplete", async () => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      Stripe.retrieve.mockResolvedValue(liveSubscription({ status: "incomplete" }));

      await deliver(eventOf("checkout.session.completed", version, paidSession));

      expect(store.plans).toEqual([planRow()]);
    });

    it("writes the live status and end date after customer.subscription.updated, not the ones in the event", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      Stripe.retrieve.mockResolvedValue(liveSubscription({ status: "past_due", cancel_at_period_end: true }));

      const statusCode = await deliver(
        eventOf("customer.subscription.updated", version, staleSubscription(version, "active"))
      );

      expect(statusCode).toBe(200);
      expect(Stripe.retrieve).toHaveBeenCalledWith("sub_1");
      expect(store.plans).toEqual([
        expect.objectContaining({ id: "plan-paid", status: "PAST_DUE", effective_until: new Date(LIVE.end * 1000) }),
      ]);
    });

    it("ends Elite at the live end after customer.subscription.deleted and starts Essentials", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      Stripe.retrieve.mockResolvedValue(liveSubscription({ status: "canceled", ended_at: LIVE.endedAt }));

      const statusCode = await deliver(
        eventOf("customer.subscription.deleted", version, staleSubscription(version, "canceled"))
      );

      expect(statusCode).toBe(200);
      expect(Stripe.retrieve).toHaveBeenCalledWith("sub_1");
      expect(store.plans.find((row) => row.id === "plan-paid")).toMatchObject({
        status: "EXPIRED",
        effective_until: new Date(LIVE.endedAt * 1000),
      });
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "essentials", price_cents: 0 })]);
    });

    it("marks the plan past due after invoice.payment_failed from the live subscription", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      Stripe.retrieve.mockResolvedValue(liveSubscription({ status: "past_due" }));

      const statusCode = await deliver(eventOf("invoice.payment_failed", version, failedInvoice(version)));

      expect(statusCode).toBe(200);
      expect(Stripe.retrieve).toHaveBeenCalledWith("sub_1");
      expect(store.plans).toEqual([expect.objectContaining({ id: "plan-paid", status: "PAST_DUE" })]);
    });

    it("keeps the plan active when invoice.payment_failed arrives after the retry already succeeded", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });

      await deliver(eventOf("invoice.payment_failed", version, failedInvoice(version)));

      expect(store.plans).toEqual([
        expect.objectContaining({ id: "plan-paid", status: "ACTIVE", effective_until: null }),
      ]);
    });
  });

  describe("a paid checkout that is not an Elite plan of this account", () => {
    const otherPrice = { object: "list", data: [{ id: "si_2", price: { id: "price_other" } }] };

    it.each([
      ["from another product on the shared Stripe account", { metadata: {}, items: otherPrice }],
      ["with a customer of another account", { customer: "cus_2" }],
    ])("is ignored with 200 when it comes %s", async (_, overrides) => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      Stripe.retrieve.mockResolvedValue(liveSubscription(overrides));

      const statusCode = await deliver(eventOf("checkout.session.completed", VERSIONS[1], paidSession));

      expect(statusCode).toBe(200);
      expect(store.plans).toEqual([planRow()]);
    });

    it("is activated for the customer of the account's own plan row without reading that customer", async () => {
      const store = buildRatePlanStore({ plans: [planRow({ stripe_customer_id: "cus_1" })] });

      expect(await deliver(eventOf("checkout.session.completed", VERSIONS[1], paidSession))).toBe(200);

      expect(Stripe.customerRetrieve).not.toHaveBeenCalled();
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "elite", stripe_subscription_id: "sub_1" })]);
    });
  });

  describe("when something fails", () => {
    it("answers an error so Stripe retries, and writes nothing, when Stripe can't give the subscription", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      Stripe.retrieve.mockRejectedValue(Object.assign(new Error("Stripe is down"), { statusCode: 500 }));

      const statusCode = await deliver(eventOf("invoice.payment_failed", VERSIONS[0], failedInvoice(VERSIONS[0])));

      expect(statusCode).toBeGreaterThanOrEqual(400);
      expect(store.plans).toEqual([PAID]);
    });

    it("answers an error when the read after starting Elite fails, and the retry ends a canceled Elite", async () => {
      const store = buildRatePlanStore({ plans: [planRow()] });
      Stripe.retrieve
        .mockResolvedValueOnce(liveSubscription())
        .mockRejectedValueOnce(Object.assign(new Error("Stripe is down"), { statusCode: 500 }))
        .mockResolvedValue(liveSubscription({ status: "canceled", ended_at: LIVE.endedAt }));
      const event = eventOf("checkout.session.completed", VERSIONS[1], paidSession);

      expect(await deliver(event)).toBeGreaterThanOrEqual(400);
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "elite" })]);
      expect(await deliver(event)).toBe(200);
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "essentials" })]);
    });

    it("answers an error so Stripe retries when the plan can't be written", async () => {
      const store = buildRatePlanStore({ plans: [planRow()], commitFailures: [conflictError()] });

      const statusCode = await deliver(eventOf("checkout.session.completed", VERSIONS[1], paidSession));

      expect(statusCode).toBeGreaterThanOrEqual(400);
      expect(store.plans).toEqual([planRow()]);
    });

    it.each([
      ["ends the known paid Elite", PAID, ["EXPIRED", "ACTIVE"]],
      ["writes nothing for an unknown one", planRow(), ["ACTIVE"]],
    ])("logs a subscription that no longer exists in Stripe and %s", async (_, row, statuses) => {
      const store = buildRatePlanStore({ plans: [row] });
      Stripe.retrieve.mockRejectedValue(
        Object.assign(new Error("No such subscription: 'sub_1'"), { code: "resource_missing", statusCode: 404 })
      );

      const statusCode = await deliver(
        eventOf("customer.subscription.deleted", VERSIONS[0], staleSubscription(VERSIONS[0], "canceled"))
      );

      expect(statusCode).toBe(200);
      expect(store.plans.map((plan) => plan.status)).toEqual(statuses);
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "essentials" })]);
      expect(console.error).toHaveBeenCalledWith("Website plan webhook: the subscription does not exist in Stripe.", {
        subscriptionId: "sub_1",
      });
    });

    it("ends the known paid Elite when the canceled live subscription has no account in its metadata", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });
      Stripe.retrieve.mockResolvedValue(liveSubscription({ status: "canceled", ended_at: LIVE.endedAt, metadata: {} }));

      const statusCode = await deliver(eventOf("customer.subscription.updated", VERSIONS[1], liveSubscription()));

      expect(statusCode).toBe(200);
      expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "essentials" })]);
    });

    it("refuses an event with a wrong signature before reading Stripe or writing", async () => {
      const store = buildRatePlanStore({ plans: [PAID] });

      const statusCode = await deliver(
        eventOf("customer.subscription.deleted", VERSIONS[1], staleSubscription(VERSIONS[1], "canceled")),
        {
          secret: "whsec_someone_else",
        }
      );

      expect(statusCode).toBe(400);
      expect(Stripe.retrieve).not.toHaveBeenCalled();
      expect(store.plans).toEqual([PAID]);
    });
  });

  it("reads a body that API Gateway sends in base64", async () => {
    const store = buildRatePlanStore({ plans: [planRow()] });

    const statusCode = await deliver(eventOf("checkout.session.completed", VERSIONS[0], paidSession), { base64: true });

    expect(statusCode).toBe(200);
    expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "elite", stripe_subscription_id: "sub_1" })]);
  });

  it("ends Elite when the subscription is canceled while the checkout event is still being handled", async () => {
    const store = buildRatePlanStore({ plans: [planRow()] });
    let finishCheckoutRead;
    const checkoutRead = new Promise((resolve) => {
      finishCheckoutRead = () => resolve(liveSubscription());
    });
    Stripe.retrieve
      .mockReturnValueOnce(checkoutRead)
      .mockResolvedValue(liveSubscription({ status: "canceled", ended_at: LIVE.endedAt }));

    const checkout = deliver(eventOf("checkout.session.completed", VERSIONS[1], paidSession));
    await new Promise((resolve) => setImmediate(resolve));
    const deleted = await deliver(eventOf("customer.subscription.deleted", VERSIONS[1], liveSubscription()));
    finishCheckoutRead();

    expect([deleted, await checkout]).toEqual([200, 200]);
    expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "essentials" })]);
    expect(store.plans.find((row) => row.stripe_subscription_id === "sub_1")).toMatchObject({ status: "EXPIRED" });
  });

  it("keeps Elite active when an older delivery that read an incomplete subscription finishes last", async () => {
    const store = buildRatePlanStore({ plans: [planRow()] });
    let finishOlderRead;
    const olderRead = new Promise((resolve) => {
      finishOlderRead = () => resolve(liveSubscription({ status: "incomplete" }));
    });
    Stripe.retrieve.mockReturnValueOnce(olderRead).mockResolvedValue(liveSubscription());

    const older = deliver(eventOf("checkout.session.completed", VERSIONS[1], paidSession));
    await new Promise((resolve) => setImmediate(resolve));
    const newer = await deliver(eventOf("customer.subscription.updated", VERSIONS[1], liveSubscription()));
    finishOlderRead();

    expect([newer, await older]).toEqual([200, 200]);
    expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "elite", status: "ACTIVE" })]);
  });

  it("keeps a cancellation at the period end that was read after the checkout but written after its new row", async () => {
    const store = buildRatePlanStore({ plans: [planRow()] });
    const cancelled = liveSubscription({ cancel_at_period_end: true });
    let finishCheckoutRead;
    let finishCancelCheck;
    Stripe.retrieve
      .mockReturnValueOnce(new Promise((resolve) => (finishCheckoutRead = () => resolve(liveSubscription()))))
      .mockResolvedValue(cancelled);
    Stripe.customerRetrieve.mockReturnValueOnce(
      new Promise(
        (resolve) =>
          (finishCancelCheck = () => resolve({ id: "cus_1", metadata: { domitsWebsiteAccountId: "host-1" } }))
      )
    );

    const checkout = deliver(eventOf("checkout.session.completed", VERSIONS[1], paidSession));
    await new Promise((resolve) => setTimeout(resolve, 5));
    const cancel = deliver(eventOf("customer.subscription.updated", VERSIONS[1], cancelled));
    await new Promise((resolve) => setTimeout(resolve, 5));
    finishCheckoutRead();
    expect(await checkout).toBe(200);
    finishCancelCheck();

    expect(await cancel).toBe(200);
    expect(currentRows(store)).toEqual([
      expect.objectContaining({ plan: "elite", effective_until: new Date(LIVE.end * 1000) }),
    ]);
  });

  it("keeps the newer live status when an older live read of the same subscription commits last", async () => {
    const store = buildRatePlanStore({ plans: [PAID] });
    let finishOlderRead;
    const olderRead = new Promise((resolve) => {
      finishOlderRead = () => resolve(liveSubscription({ status: "past_due" }));
    });
    Stripe.retrieve.mockReturnValueOnce(olderRead).mockResolvedValueOnce(liveSubscription({ status: "active" }));
    const event = eventOf("customer.subscription.updated", VERSIONS[1], liveSubscription());

    const older = deliver(event);
    await new Promise((resolve) => setImmediate(resolve));
    const newer = await deliver(event);
    finishOlderRead();

    expect([newer, await older]).toEqual([200, 200]);
    expect(store.plans).toEqual([expect.objectContaining({ id: "plan-paid", status: "ACTIVE" })]);
  });

  it("keeps one Elite row when the same checkout event arrives twice at the same moment", async () => {
    const store = buildRatePlanStore({ plans: [planRow()] });
    store.holdCommitsUntil(2);
    const event = eventOf("checkout.session.completed", VERSIONS[1], paidSession);

    const firstRound = await Promise.all([deliver(event), deliver(event)]);
    const retried =
      firstRound.includes(200) && firstRound.every((statusCode) => statusCode === 200) ? 200 : await deliver(event);

    expect(retried).toBe(200);
    expect(currentRows(store)).toEqual([expect.objectContaining({ plan: "elite", stripe_subscription_id: "sub_1" })]);
    expect(store.plans.filter((row) => row.stripe_subscription_id === "sub_1")).toHaveLength(1);
  });

  it.each([
    ["an event it does not handle", eventOf("customer.created", VERSIONS[0], { id: "cus_1", object: "customer" })],
    [
      "an invoice that is not for a subscription",
      eventOf("invoice.payment_failed", VERSIONS[0], { id: "in_2", object: "invoice", customer: "cus_1" }),
    ],
    [
      "a checkout that is not a subscription",
      eventOf("checkout.session.completed", VERSIONS[1], { ...paidSession, mode: "payment", subscription: null }),
    ],
  ])("accepts %s without reading Stripe or writing", async (_, event) => {
    const store = buildRatePlanStore({ plans: [PAID] });

    const statusCode = await deliver(event);

    expect(statusCode).toBe(200);
    expect(Stripe.retrieve).not.toHaveBeenCalled();
    expect(store.plans).toEqual([PAID]);
  });
});
