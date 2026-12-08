import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import {
  DirectBookingWebsiteRatePlanService,
  getConfiguredElitePriceCents,
  getWebsiteEntitlements,
  hasWebsiteEntitlement,
} from "../../functions/PropertyHandler/business/service/directBookingWebsiteRatePlanService.js";

const plan = (overrides = {}) => ({
  id: "plan-1",
  account_id: "host-1",
  plan: "essentials",
  price_cents: 0,
  currency: "EUR",
  billing_frequency: "monthly",
  status: "ACTIVE",
  effective_from: new Date("2026-10-06T08:00:00.000Z"),
  effective_until: null,
  stripe_customer_id: null,
  stripe_subscription_id: null,
  ...overrides,
});

describe("DirectBookingWebsiteRatePlanService", () => {
  let repository;
  let stripeRepository;
  let service;

  beforeEach(() => {
    repository = {
      findCurrentByAccountId: jest.fn(),
      findCurrentPaidByAccountId: jest.fn(),
      findLatestByAccountId: jest.fn(),
      createPlan: jest.fn(),
      updatePlanById: jest.fn(),
      updatePlanFromLiveRead: jest.fn(),
      findByStripeSubscriptionId: jest.fn(),
      activatePaidPlan: jest.fn(),
      expireSubscriptionAndCreateEssentials: jest.fn(),
    };
    stripeRepository = {
      findWebsiteCustomer: jest.fn().mockResolvedValue(null),
      createWebsiteCustomer: jest.fn().mockResolvedValue({ id: "cus_1" }),
      listSubscriptions: jest.fn().mockResolvedValue([]),
      listOpenCheckoutSessions: jest.fn().mockResolvedValue([]),
      expireCheckoutSession: jest.fn(),
      createEliteCheckoutSession: jest.fn(),
      cancelSubscriptionAtPeriodEnd: jest.fn(),
      resumeSubscription: jest.fn(),
      constructWebhookEvent: jest.fn(),
      getSubscription: jest.fn(),
      getTaxRate: jest.fn().mockResolvedValue({ id: "txr_vat", active: true, inclusive: false, percentage: 21 }),
    };
    service = new DirectBookingWebsiteRatePlanService(repository, stripeRepository);
  });

  afterEach(() => {
    delete process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS;
    delete process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID;
    delete process.env.DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID;
    delete process.env.DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL;
    delete process.env.DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED;
    delete process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS;
  });

  it("defines pricing and the entitlement boundary", () => {
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    expect(getConfiguredElitePriceCents()).toBe(4300);
    delete process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS;
    expect(getConfiguredElitePriceCents()).toBeNull();
    expect(getWebsiteEntitlements("essentials")).toEqual([
      "website.basic",
      "website.booking",
      "website.basic_customization",
      "website.basic_seo",
    ]);
    expect(hasWebsiteEntitlement("essentials", "website.custom_domain")).toBe(false);
    expect(hasWebsiteEntitlement("elite", "website.custom_domain")).toBe(true);
    expect(hasWebsiteEntitlement("elite", "website.ai")).toBe(true);
  });

  it("provisions Essentials for a new host", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(null);
    repository.findLatestByAccountId.mockResolvedValue(null);
    repository.createPlan.mockResolvedValue(plan());
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";

    const currentPlan = await service.getCurrentPlan("host-1");
    expect(currentPlan).toMatchObject({
      plan: "essentials",
      price: 0,
      currency: "EUR",
      billingFrequency: "monthly",
      elitePriceCents: 4300,
      checkoutEnabled: false,
    });
    expect(repository.createPlan).toHaveBeenCalledWith(expect.objectContaining({
      account_id: "host-1", plan: "essentials", price_cents: 0, status: "ACTIVE"
    }));
  });

  it("returns 503 without leaking the database error when the rate-plan table is missing", async () => {
    repository.findCurrentByAccountId.mockRejectedValue(Object.assign(
      new Error('relation "main.direct_booking_website_rate_plans" does not exist'),
      { code: "42P01" }
    ));

    await expect(service.getCurrentPlan("host-1")).rejects.toMatchObject({
      statusCode: 503,
      message: "Direct booking website rate plans are temporarily unavailable. Complete the database migration before retrying.",
    });
  });

  it("reports checkout as enabled only when all release configuration is present", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(plan());
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID = "price_elite";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED = "true";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID = "txr_vat";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS = "host-1";

    await expect(service.getCurrentPlan("host-1")).resolves.toMatchObject({
      elitePriceCents: 4300,
      checkoutEnabled: true,
    });
  });

  it.each([
    "DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS",
    "DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID",
  ])("refuses Elite checkout when %s is missing", async (missingVariable) => {
    repository.findCurrentByAccountId.mockResolvedValue(plan());
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID = "price_elite";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED = "true";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    delete process.env[missingVariable];

    await expect(service.changePlan({
      accountId: "host-1", targetPlan: "elite", customerEmail: "host@example.com"
    })).rejects.toMatchObject({
      statusCode: 503,
      message: "Elite checkout is disabled until the rate-plan database migration and Stripe webhook are configured.",
    });

    expect(stripeRepository.createEliteCheckoutSession).not.toHaveBeenCalled();
  });

  it("blocks Elite-only entitlements for Essentials", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(plan());
    await expect(service.requireEntitlement("host-1", "website.custom_domain"))
      .rejects.toMatchObject({ statusCode: 403 });
  });

  it("allows Elite-only entitlements for Elite", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(plan({
      plan: "elite", price_cents: 4300, stripe_subscription_id: "sub_1"
    }));
    await expect(service.requireEntitlement("host-1", "website.custom_domain"))
      .resolves.toMatchObject({ plan: "elite" });
  });

  it("starts Elite checkout without granting Elite first", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(plan());
    stripeRepository.createEliteCheckoutSession.mockResolvedValue({
      id: "cs_1", url: "https://checkout.stripe.com/cs_test"
    });
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID = "price_elite";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID = "txr_vat";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    process.env.DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL = "https://example.com/success?session_id={CHECKOUT_SESSION_ID}";
    process.env.DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL = "https://example.com/cancel?source=plans#checkout";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED = "true";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS = "host-1";

    await expect(service.changePlan({
      accountId: "host-1", targetPlan: "elite", customerEmail: "host@example.com"
    })).resolves.toMatchObject({
      action: "checkout_required",
      plan: { plan: "essentials" },
      checkoutSessionId: "cs_1",
    });

    expect(repository.updatePlanById).not.toHaveBeenCalled();
    expect(stripeRepository.createEliteCheckoutSession).toHaveBeenCalledWith(expect.objectContaining({
      successUrl: "https://example.com/success?session_id={CHECKOUT_SESSION_ID}&websiteCheckout=success",
      cancelUrl: "https://example.com/cancel?source=plans&websiteCheckout=cancelled#checkout",
    }));
  });

  it("refuses Elite checkout when webhook configuration is missing", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(plan());
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID = "price_elite";
    process.env.DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL = "https://example.com/success";
    process.env.DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL = "https://example.com/cancel";
    process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED = "true";
    delete process.env.STRIPE_WEBHOOK_SECRET;

    await expect(service.changePlan({
      accountId: "host-1", targetPlan: "elite", customerEmail: "host@example.com"
    })).rejects.toMatchObject({
      statusCode: 503,
      message: "Elite checkout is disabled until the rate-plan database migration and Stripe webhook are configured.",
    });

    expect(stripeRepository.createEliteCheckoutSession).not.toHaveBeenCalled();
  });

  it("refuses Elite checkout until deployment readiness is explicitly enabled", async () => {
    repository.findCurrentByAccountId.mockResolvedValue(plan());
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID = "price_elite";
    process.env.DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL = "https://example.com/success";
    process.env.DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL = "https://example.com/cancel";
    process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
    delete process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED;

    await expect(service.changePlan({
      accountId: "host-1", targetPlan: "elite", customerEmail: "host@example.com"
    })).rejects.toMatchObject({
      statusCode: 503,
      message: "Elite checkout is disabled until the rate-plan database migration and Stripe webhook are configured.",
    });

    expect(stripeRepository.createEliteCheckoutSession).not.toHaveBeenCalled();
  });

  it("activates Elite after a paid checkout webhook", async () => {
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID = "price_elite";
    repository.findByStripeSubscriptionId.mockResolvedValue(null);
    repository.findLatestByAccountId.mockResolvedValue(plan({ stripe_customer_id: "cus_1" }));
    stripeRepository.constructWebhookEvent.mockResolvedValue({
      type: "checkout.session.completed",
      data: { object: {
        mode: "subscription",
        payment_status: "paid",
        metadata: { accountId: "host-1" },
        subscription: "sub_1",
        customer: "cus_1",
      }},
    });
    stripeRepository.getSubscription.mockResolvedValue({
      id: "sub_1", customer: "cus_1", status: "active",
      items: { data: [{ price: { id: "price_elite" }, current_period_start: 1791283200, current_period_end: 1793961600 }] },
    });
    repository.activatePaidPlan.mockResolvedValue(plan({
      plan: "elite", price_cents: 4300, stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1"
    }));

    await expect(service.handleStripeWebhook("raw", "sig")).resolves.toEqual({ handled: true });
    expect(repository.activatePaidPlan).toHaveBeenCalledWith(expect.objectContaining({
      accountId: "host-1", plan: "elite", priceCents: 4300,
      stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "ACTIVE"
    }));
  });

  it("does not activate a paid subscription without a configured Elite price", async () => {
    repository.findByStripeSubscriptionId.mockResolvedValue(null);

    await expect(service.activateEliteFromSubscription("host-1", {
      id: "sub_missing_price",
      customer: "cus_1",
      status: "active",
      cancel_at_period_end: false,
    })).rejects.toMatchObject({
      statusCode: 503,
      message: "Elite plan price is not configured.",
    });
    expect(repository.activatePaidPlan).not.toHaveBeenCalled();
  });

  it("does not set an end date on a new Elite row when the subscription renews normally", async () => {
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    repository.findByStripeSubscriptionId.mockResolvedValue(null);
    repository.activatePaidPlan.mockResolvedValue(plan({
      plan: "elite",
      price_cents: 4300,
      stripe_subscription_id: "sub_renewing",
    }));

    await service.activateEliteFromSubscription("host-1", {
      id: "sub_renewing",
      customer: "cus_1",
      status: "active",
      cancel_at_period_end: false,
      items: { data: [{ current_period_start: 1791283200, current_period_end: 1793961600 }] },
    });

    expect(repository.activatePaidPlan).toHaveBeenCalledWith(expect.objectContaining({
      effectiveUntil: null,
    }));
  });

  it("sets the Elite end date when Stripe has scheduled cancellation", async () => {
    process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS = "4300";
    repository.findByStripeSubscriptionId.mockResolvedValue(null);
    repository.activatePaidPlan.mockResolvedValue(plan({
      plan: "elite",
      price_cents: 4300,
      stripe_subscription_id: "sub_canceling",
    }));

    await service.activateEliteFromSubscription("host-1", {
      id: "sub_canceling",
      customer: "cus_1",
      status: "active",
      cancel_at_period_end: true,
      items: { data: [{ current_period_start: 1791283200, current_period_end: 1793961600 }] },
    });

    expect(repository.activatePaidPlan).toHaveBeenCalledWith(expect.objectContaining({
      effectiveUntil: new Date(1793961600 * 1000),
    }));
  });

  it("does not create Elite for an incomplete first payment", async () => {
    repository.findByStripeSubscriptionId.mockResolvedValue(null);

    await expect(service.activateEliteFromSubscription("host-1", {
      id: "sub_incomplete",
      customer: "cus_1",
      status: "incomplete",
      cancel_at_period_end: false,
      items: { data: [{ current_period_start: 1791283200, current_period_end: 1793961600 }] },
    })).resolves.toBeNull();

    expect(repository.activatePaidPlan).not.toHaveBeenCalled();
  });

  it("handles repeated subscription events idempotently", async () => {
    const current = plan({
      plan: "elite", price_cents: 4300, stripe_subscription_id: "sub_1"
    });
    repository.findByStripeSubscriptionId.mockResolvedValue(current);

    await expect(service.activateEliteFromSubscription("host-1", {
      id: "sub_1", customer: "cus_1", status: "active",
      items: { data: [{ current_period_start: 1791283200, current_period_end: 1793961600 }] },
    })).resolves.toBe(current);

    expect(repository.activatePaidPlan).not.toHaveBeenCalled();
    expect(repository.updatePlanFromLiveRead).toHaveBeenCalledWith("plan-1", expect.objectContaining({
      status: "ACTIVE", effective_until: null, stripe_customer_id: "cus_1"
    }), expect.any(Date));
  });

  it("schedules Elite downgrade for the paid period end", async () => {
    const current = plan({
      plan: "elite", price_cents: 4300, stripe_subscription_id: "sub_1"
    });
    repository.findCurrentByAccountId.mockResolvedValue(current);
    stripeRepository.cancelSubscriptionAtPeriodEnd.mockResolvedValue({
      items: { data: [{ current_period_end: 1793961600 }] },
    });
    repository.updatePlanById.mockResolvedValue({
      ...current, effective_until: new Date(1793961600 * 1000)
    });

    await expect(service.changePlan({ accountId: "host-1", targetPlan: "essentials" }))
      .resolves.toMatchObject({
        action: "downgrade_scheduled",
        plan: { plan: "elite", effectiveUntil: new Date(1793961600 * 1000) }
      });
    expect(stripeRepository.cancelSubscriptionAtPeriodEnd).toHaveBeenCalledWith("sub_1");
  });

  it("restores an Elite subscription before the paid period ends", async () => {
    const current = plan({
      plan: "elite", price_cents: 4300, stripe_subscription_id: "sub_1",
      effective_until: new Date("2026-11-01T00:00:00.000Z")
    });
    repository.findCurrentByAccountId.mockResolvedValue(current);
    repository.updatePlanById.mockResolvedValue({ ...current, effective_until: null });

    await expect(service.changePlan({ accountId: "host-1", targetPlan: "elite" }))
      .resolves.toMatchObject({ action: "upgrade_restored" });
    expect(stripeRepository.resumeSubscription).toHaveBeenCalledWith("sub_1");
    expect(repository.updatePlanById).toHaveBeenCalledWith("plan-1", { effective_until: null });
  });

  it("marks Elite past due after a failed invoice", async () => {
    const current = plan({ plan: "elite", stripe_subscription_id: "sub_1" });
    repository.findByStripeSubscriptionId.mockResolvedValue(current);
    stripeRepository.constructWebhookEvent.mockResolvedValue({
      type: "invoice.payment_failed",
      data: {
        object: {
          parent: {
            subscription_details: {
              subscription: "sub_1",
            },
          },
        },
      },
    });

    stripeRepository.getSubscription.mockResolvedValue({
      id: "sub_1", customer: "cus_1", status: "past_due", cancel_at_period_end: false,
      metadata: { accountId: "host-1" },
      items: { data: [{ current_period_start: 1791283200, current_period_end: 1793961600 }] },
    });

    await expect(service.handleStripeWebhook("raw", "sig")).resolves.toEqual({ handled: true });
    expect(stripeRepository.getSubscription).toHaveBeenCalledWith("sub_1");
    expect(repository.updatePlanFromLiveRead).toHaveBeenCalledWith("plan-1", {
      status: "PAST_DUE", effective_until: null, stripe_customer_id: "cus_1",
    }, expect.any(Date));
  });

  it("returns Essentials after Elite is deleted", async () => {
    stripeRepository.constructWebhookEvent.mockResolvedValue({
      type: "customer.subscription.deleted",
      data: { object: { id: "sub_1" } },
    });
    repository.findByStripeSubscriptionId.mockResolvedValue(plan({ stripe_subscription_id: "sub_1" }));
    repository.expireSubscriptionAndCreateEssentials.mockResolvedValue(plan());
    stripeRepository.getSubscription.mockResolvedValue({
      id: "sub_1", customer: "cus_1", status: "canceled", ended_at: 1793961600, metadata: { accountId: "host-1" },
    });

    await expect(service.handleStripeWebhook("raw", "sig")).resolves.toEqual({ handled: true });
    expect(repository.expireSubscriptionAndCreateEssentials).toHaveBeenCalledWith(
      "sub_1", new Date(1793961600 * 1000)
    );
  });

  describe("getCurrentEntitlements", () => {
    const ESSENTIALS_VIEW = {
      plan: "essentials",
      entitlements: getWebsiteEntitlements("essentials"),
      effectiveUntil: null,
    };

    const expectNothingWritten = () => {
      expect(repository.findLatestByAccountId).not.toHaveBeenCalled();
      expect(repository.createPlan).not.toHaveBeenCalled();
      expect(repository.updatePlanById).not.toHaveBeenCalled();
      expect(repository.activatePaidPlan).not.toHaveBeenCalled();
    };

    it("reads Essentials for a host without a current plan and writes no plan row", async () => {
      repository.findCurrentByAccountId.mockResolvedValue(null);

      await expect(service.getCurrentEntitlements("host-1")).resolves.toEqual(ESSENTIALS_VIEW);
      expect(repository.findCurrentByAccountId).toHaveBeenCalledWith("host-1");
      expectNothingWritten();
    });

    it("reads a plan whose end date has passed as Essentials without expiring it", async () => {
      repository.findCurrentByAccountId.mockResolvedValue(plan({
        plan: "elite", effective_until: new Date(Date.now() - 60_000),
      }));

      await expect(service.getCurrentEntitlements("host-1")).resolves.toEqual(ESSENTIALS_VIEW);
      expectNothingWritten();
    });

    it.each([
      ["a paid Elite plan", { price_cents: 4300, stripe_subscription_id: "sub_1" }],
      ["an Elite plan without a subscription or an end date", { stripe_subscription_id: null, effective_until: null }],
    ])("reads %s with the Elite entitlements and no end date", async (_label, fields) => {
      repository.findCurrentByAccountId.mockResolvedValue(plan({ plan: "elite", ...fields }));

      await expect(service.getCurrentEntitlements("host-1")).resolves.toEqual({
        plan: "elite",
        entitlements: getWebsiteEntitlements("elite"),
        effectiveUntil: null,
      });
      expectNothingWritten();
    });

    it("reads an Elite plan whose end date is still ahead with its entitlements and its end date", async () => {
      const effectiveUntil = new Date(Date.now() + 86_400_000);
      repository.findCurrentByAccountId.mockResolvedValue(plan({ plan: "elite", effective_until: effectiveUntil }));

      await expect(service.getCurrentEntitlements("host-1")).resolves.toEqual({
        plan: "elite",
        entitlements: getWebsiteEntitlements("elite"),
        effectiveUntil,
      });
    });

    it("reads a current Essentials row as Essentials", async () => {
      repository.findCurrentByAccountId.mockResolvedValue(plan());

      await expect(service.getCurrentEntitlements("host-1")).resolves.toEqual(ESSENTIALS_VIEW);
    });

    it("refuses a missing account id without reading a plan", async () => {
      await expect(service.getCurrentEntitlements("")).rejects.toMatchObject({ statusCode: 400 });
      expect(repository.findCurrentByAccountId).not.toHaveBeenCalled();
    });

    it("answers 503 when the rate plan table is missing and passes other read failures on", async () => {
      repository.findCurrentByAccountId.mockRejectedValueOnce(Object.assign(
        new Error('relation "main.direct_booking_website_rate_plans" does not exist'),
        { code: "42P01" }
      ));
      const timeout = new Error("connection timed out");
      repository.findCurrentByAccountId.mockRejectedValueOnce(timeout);

      await expect(service.getCurrentEntitlements("host-1")).rejects.toMatchObject({ statusCode: 503 });
      await expect(service.getCurrentEntitlements("host-1")).rejects.toBe(timeout);
    });
  });

  it("rejects unsupported plans", async () => {
    await expect(service.changePlan({
      accountId: "host-1", targetPlan: "enterprise"
    })).rejects.toMatchObject({
      statusCode: 400,
      message: "Unsupported direct booking website plan.",
    });
  });
});
