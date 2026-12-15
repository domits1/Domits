import {
  DirectBookingWebsiteRatePlanRepository,
  PAID_PLAN_OF_OTHER_SUBSCRIPTION,
  UNPAID_PLAN_CHANGE_OUTCOMES,
} from "../../data/repository/directBookingWebsiteRatePlanRepository.js";
import { DirectBookingWebsiteStripeRepository } from "../../data/repository/directBookingWebsiteStripeRepository.js";
import { isEliteSelfSelectOnFor } from "../../util/websiteEliteSelfSelect.js";
import { listsAccount } from "../../util/websiteAccountList.js";
import { CURRENT_SUBSCRIPTION_STATUSES, WebsiteEliteCheckout } from "./websiteEliteCheckout.js";

export const ELITE_CHECKOUT_ACCOUNT_IDS_VARIABLE = "DIRECT_BOOKING_WEBSITE_CHECKOUT_ACCOUNT_IDS";
export const ELITE_TAX_RATE_ID_VARIABLE = "DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID";

export const WEBSITE_PLAN_NAMES = Object.freeze({
  ESSENTIALS: "essentials",
  ELITE: "elite",
});

export const WEBSITE_PLAN_ENTITLEMENTS = Object.freeze({
  essentials: Object.freeze([
    "website.basic",
    "website.booking",
    "website.basic_customization",
    "website.basic_seo",
  ]),
  elite: Object.freeze([
    "website.basic",
    "website.booking",
    "website.basic_customization",
    "website.basic_seo",
    "website.custom_domain",
    "website.advanced_builder",
    "website.unlimited_pages",
    "website.multi_property",
    "website.multilingual",
    "website.multi_currency",
    "website.advanced_seo",
    "website.analytics",
    "website.crm",
    "website.ai",
    "website.upsells",
    "website.experiments",
  ]),
});

const ACTIVE_PLAN_STATUSES = new Set(["ACTIVE", "PAST_DUE", "TRIALING"]);
const DEFAULT_CURRENCY = "EUR";
const DEFAULT_BILLING_FREQUENCY = "monthly";
export const BILLING_PORTAL_RETURN_URL_VARIABLE = "DIRECT_BOOKING_WEBSITE_BILLING_PORTAL_RETURN_URL";
const getBillingPortalReturnUrl = () => String(process.env[BILLING_PORTAL_RETURN_URL_VARIABLE] || "").trim();

export const getConfiguredElitePriceCents = () => {
  const rawValue = String(process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_CENTS || "").trim();
  if (!rawValue) return null;

  const configured = Number(rawValue);
  return Number.isInteger(configured) && configured > 0 ? configured : null;
};

export const isWebsiteCheckoutEnabled = () =>
  String(process.env.DIRECT_BOOKING_WEBSITE_CHECKOUT_ENABLED || "").trim() === "true" &&
  Boolean(String(process.env.STRIPE_WEBHOOK_SECRET || "").trim()) &&
  Boolean(getConfiguredElitePriceCents()) &&
  Boolean(String(process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID || "").trim());

const getEliteTaxRateId = () => String(process.env[ELITE_TAX_RATE_ID_VARIABLE] || "").trim();

export const isEliteCheckoutOpenFor = (accountId) =>
  isWebsiteCheckoutEnabled() && listsAccount(ELITE_CHECKOUT_ACCOUNT_IDS_VARIABLE, accountId);

export const getWebsiteEntitlements = (plan) =>
  WEBSITE_PLAN_ENTITLEMENTS[plan] ? [...WEBSITE_PLAN_ENTITLEMENTS[plan]] : [];

export const hasWebsiteEntitlement = (plan, entitlement) =>
  getWebsiteEntitlements(plan).includes(entitlement);

const withCheckoutStatus = (rawUrl, checkoutStatus) => {
  const value = String(rawUrl || "").trim();
  if (!value) return value;

  const hashIndex = value.indexOf("#");
  const baseUrl = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const hash = hashIndex === -1 ? "" : value.slice(hashIndex);
  let separator = "?";
  if (baseUrl.includes("?")) {
    if (baseUrl.endsWith("?") || baseUrl.endsWith("&")) {
      separator = "";
    } else {
      separator = "&";
    }
  }

  return `${baseUrl}${separator}websiteCheckout=${encodeURIComponent(checkoutStatus)}${hash}`;
};

const serviceError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const isRatePlanTableUnavailableError = (error) => {
  const code = String(error?.code || error?.driverError?.code || error?.cause?.code || "");
  const message = String(
    error?.message || error?.driverError?.message || error?.cause?.message || ""
  ).toLowerCase();
  return code === "42P01" ||
    (message.includes("direct_booking_website_rate_plans") &&
      /(does not exist|doesn't exist|undefined table|unknown table|table not found|relation not found)/.test(message));
};

const toRatePlanReadError = (error) =>
  isRatePlanTableUnavailableError(error)
    ? serviceError(
      "Direct booking website rate plans are temporarily unavailable. Complete the database migration before retrying.",
      503
    )
    : error;

const hasPlanEnded = (plan) =>
  Boolean(plan.effective_until) && new Date(plan.effective_until).getTime() <= Date.now();

const fromUnix = (value) =>
  Number.isFinite(Number(value)) ? new Date(Number(value) * 1000) : null;

const getSubscriptionPeriodStart = (subscription) =>
  fromUnix(subscription?.items?.data?.[0]?.current_period_start) ||
  fromUnix(subscription?.current_period_start) ||
  fromUnix(subscription?.start_date);

const getSubscriptionPeriodEnd = (subscription) =>
  fromUnix(subscription?.items?.data?.[0]?.current_period_end) ||
  fromUnix(subscription?.current_period_end);

const stripeStatus = (value) => {
  switch (String(value || "").toLowerCase()) {
    case "active": return "ACTIVE";
    case "trialing": return "TRIALING";
    case "past_due":
    case "unpaid": return "PAST_DUE";
    case "incomplete":
    case "incomplete_expired": return "INCOMPLETE";
    case "canceled": return "CANCELLED";
    default: return "PAST_DUE";
  }
};

const HANDLED_WEBHOOK_EVENTS = new Set([
  "checkout.session.completed",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
]);

const hasSubscriptionEnded = (subscription) => !subscription || stripeStatus(subscription.status) === "CANCELLED";

const idOf = (value) => String((typeof value === "string" ? value : value?.id) || "");

export const readEventSubscriptionId = (event) => {
  const object = event?.data?.object;
  switch (event?.type) {
    case "checkout.session.completed":
      return object?.mode === "subscription" ? idOf(object?.subscription) : "";
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return idOf(object?.id);
    case "invoice.payment_failed":
      return idOf(object?.subscription) || idOf(object?.parent?.subscription_details?.subscription);
    default:
      return "";
  }
};

const PAID_PLAN_REFUSAL = "This website plan has a paid subscription, so it cannot be changed without payment.";

const canChoosePlanWithoutPayment = (accountId, stripeSubscriptionId) =>
  isEliteSelfSelectOnFor(accountId) && !stripeSubscriptionId;

const toView = (plan) => ({
  id: plan.id,
  accountId: plan.account_id,
  plan: plan.plan,
  price: Number(plan.price_cents || 0) / 100,
  priceCents: Number(plan.price_cents || 0),
  elitePriceCents: getConfiguredElitePriceCents(),
  checkoutEnabled: isEliteCheckoutOpenFor(plan.account_id) && Boolean(getEliteTaxRateId()),
  currency: plan.currency || DEFAULT_CURRENCY,
  billingFrequency: plan.billing_frequency || DEFAULT_BILLING_FREQUENCY,
  status: plan.status,
  effectiveFrom: plan.effective_from,
  effectiveUntil: plan.effective_until,
  stripeCustomerId: plan.stripe_customer_id || null,
  stripeSubscriptionId: plan.stripe_subscription_id || null,
  entitlements: getWebsiteEntitlements(plan.plan),
  eliteSelfSelectAvailable: canChoosePlanWithoutPayment(plan.account_id, plan.stripe_subscription_id),
  billingPortalAvailable: Boolean(plan.stripe_customer_id && getBillingPortalReturnUrl()),
});

const toEntitlementsView = (plan) => ({
  plan: plan.plan,
  entitlements: getWebsiteEntitlements(plan.plan),
  effectiveUntil: plan.effective_until ?? null,
});

export class DirectBookingWebsiteRatePlanService {
  constructor(
    repository = new DirectBookingWebsiteRatePlanRepository(),
    stripeRepository = new DirectBookingWebsiteStripeRepository()
  ) {
    this.repository = repository;
    this.stripeRepository = stripeRepository;
    this.eliteCheckout = new WebsiteEliteCheckout(stripeRepository);
  }

  async getCurrentPlan(accountId) {
    if (!accountId) throw serviceError("accountId is required.");

    try {
      const current = await this.repository.findCurrentByAccountId(accountId);
      if (current) return toView(current);

      const latest = await this.repository.findLatestByAccountId(accountId);
      if (latest && ACTIVE_PLAN_STATUSES.has(latest.status) && hasPlanEnded(latest)) {
        await this.repository.updatePlanById(latest.id, { status: "EXPIRED" });
      }

      try {
        const created = await this.repository.createPlan({
          account_id: accountId,
          plan: WEBSITE_PLAN_NAMES.ESSENTIALS,
          price_cents: 0,
          currency: DEFAULT_CURRENCY,
          billing_frequency: DEFAULT_BILLING_FREQUENCY,
          status: "ACTIVE",
          effective_from: new Date(),
          effective_until: null,
          stripe_customer_id: latest?.stripe_customer_id || null,
        });
        return toView(created);
      } catch (error) {
        if (String(error?.code || "") === "23505") {
          const racedCurrent = await this.repository.findCurrentByAccountId(accountId);
          if (racedCurrent) return toView(racedCurrent);
        }
        throw error;
      }
    } catch (error) {
      throw toRatePlanReadError(error);
    }
  }

  async getCurrentEntitlements(accountId) {
    if (!accountId) throw serviceError("accountId is required.");

    try {
      const current = await this.repository.findCurrentByAccountId(accountId);
      const servedPlan = current && !hasPlanEnded(current) ? current : { plan: WEBSITE_PLAN_NAMES.ESSENTIALS };
      return toEntitlementsView(servedPlan);
    } catch (error) {
      throw toRatePlanReadError(error);
    }
  }

  async requireEntitlement(accountId, entitlement) {
    const current = await this.getCurrentPlan(accountId);
    if (hasWebsiteEntitlement(current.plan, entitlement)) return current;
    throw serviceError(
      `Your current direct booking website plan does not include "${entitlement}".`,
      403
    );
  }

  async changePlan({ accountId, targetPlan, customerEmail, withoutPayment }) {
    if (!accountId) throw serviceError("accountId is required.");
    if (!Object.values(WEBSITE_PLAN_NAMES).includes(targetPlan)) {
      throw serviceError("Unsupported direct booking website plan.");
    }
    if (withoutPayment !== undefined && typeof withoutPayment !== "boolean") {
      throw serviceError("withoutPayment must be true or false.");
    }

    if (withoutPayment === true) return this.changePlanWithoutPayment(accountId, targetPlan);

    const current = await this.getCurrentPlan(accountId);

    if (current.plan === targetPlan) {
      if (targetPlan === WEBSITE_PLAN_NAMES.ELITE && current.effectiveUntil && current.stripeSubscriptionId) {
        await this.stripeRepository.resumeSubscription(current.stripeSubscriptionId);
        const updated = await this.repository.updatePlanById(current.id, { effective_until: null });
        return { action: "upgrade_restored", plan: toView(updated) };
      }
      return { action: "unchanged", plan: current };
    }

    if (targetPlan === WEBSITE_PLAN_NAMES.ELITE) {
      if (!isWebsiteCheckoutEnabled()) {
        throw serviceError(
          "Elite checkout is disabled until the rate-plan database migration and Stripe webhook are configured.",
          503
        );
      }
      if (!isEliteCheckoutOpenFor(accountId)) {
        throw serviceError("Elite checkout is not open for your account yet.", 403);
      }

      const session = await this.eliteCheckout.start({
        accountId,
        email: customerEmail,
        knownCustomerId: current.stripeCustomerId,
        priceId: String(process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID || "").trim(),
        taxRateId: getEliteTaxRateId(),
        successUrl: withCheckoutStatus(
          process.env.DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL,
          "success"
        ),
        cancelUrl: withCheckoutStatus(
          process.env.DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL,
          "cancelled"
        ),
      });
      return {
        action: "checkout_required",
        plan: current,
        checkoutUrl: session.url,
        checkoutSessionId: session.id,
      };
    }

    if (current.stripeSubscriptionId) {
      const subscription = await this.stripeRepository.cancelSubscriptionAtPeriodEnd(current.stripeSubscriptionId);
      const effectiveUntil = getSubscriptionPeriodEnd(subscription);
      if (!effectiveUntil) {
        throw serviceError("Stripe did not return a billing period end date for the current subscription.", 502);
      }
      const updated = await this.repository.updatePlanById(current.id, {
        effective_until: effectiveUntil,
      });
      return { action: "downgrade_scheduled", plan: toView(updated) };
    }

    const now = new Date();
    await this.repository.updatePlanById(current.id, {
      status: "EXPIRED",
      effective_until: now,
    });
    const essentials = await this.repository.createPlan({
      account_id: accountId,
      plan: WEBSITE_PLAN_NAMES.ESSENTIALS,
      price_cents: 0,
      currency: current.currency || DEFAULT_CURRENCY,
      billing_frequency: current.billingFrequency || DEFAULT_BILLING_FREQUENCY,
      status: "ACTIVE",
      effective_from: now,
      effective_until: null,
      stripe_customer_id: current.stripeCustomerId,
      stripe_subscription_id: null,
    });
    return { action: "downgraded", plan: toView(essentials) };
  }

  async openBillingPortal(accountId) {
    const current = await this.getCurrentPlan(accountId);
    if (!current.stripeCustomerId) {
      throw serviceError("There is no billing account for your website plan yet.", 409);
    }
    const returnUrl = getBillingPortalReturnUrl();
    if (!returnUrl) {
      throw serviceError("Billing management is not set up yet. Please try again later.", 503);
    }

    let session;
    try {
      session = await this.stripeRepository.createBillingPortalSession({
        customerId: current.stripeCustomerId,
        returnUrl,
      });
    } catch (error) {
      console.error("Website billing portal could not be opened.", {
        accountId,
        type: error?.type,
        code: error?.code,
        message: error?.message,
      });
      throw serviceError("We could not open billing management with Stripe. Please try again in a moment.", 502);
    }
    return { action: "billing_portal", url: session.url };
  }

  async changePlanWithoutPayment(accountId, targetPlan) {
    if (!isEliteSelfSelectOnFor(accountId)) {
      throw serviceError("Choosing a website plan without payment is not available for this account.", 409);
    }
    const current = await this.getCurrentPlan(accountId);
    if (current.stripeSubscriptionId) throw serviceError(PAID_PLAN_REFUSAL, 409);
    if (current.plan === targetPlan) return { action: "unchanged", plan: current };

    const result = await this.repository.replaceUnpaidPlan({ accountId, targetPlan });
    if (result.outcome === UNPAID_PLAN_CHANGE_OUTCOMES.PAID_PLAN_ACTIVE) throw serviceError(PAID_PLAN_REFUSAL, 409);
    if (result.outcome === UNPAID_PLAN_CHANGE_OUTCOMES.CONFLICT) {
      throw serviceError("The website plan changed at the same time. Reload the page and try again.", 409);
    }
    if (result.outcome === UNPAID_PLAN_CHANGE_OUTCOMES.UNCHANGED) {
      return { action: "unchanged", plan: toView(result.plan) };
    }
    const action = targetPlan === WEBSITE_PLAN_NAMES.ELITE ? "upgraded" : "downgraded";
    return { action, plan: toView(result.plan) };
  }

  async handleStripeWebhook(rawBody, signature) {
    const event = await this.stripeRepository.constructWebhookEvent(
      rawBody,
      signature,
      String(process.env.STRIPE_WEBHOOK_SECRET || "").trim()
    );
    if (!HANDLED_WEBHOOK_EVENTS.has(event?.type)) return { handled: false };

    const subscriptionId = readEventSubscriptionId(event);
    if (!subscriptionId) return { handled: true };

    const accountIdHint = event.type === "checkout.session.completed" ? event.data?.object?.metadata?.accountId : null;
    return this.syncSubscriptionFromStripe(subscriptionId, accountIdHint);
  }

  async syncSubscriptionFromStripe(subscriptionId, accountIdHint) {
    const known = await this.repository.findByStripeSubscriptionId(subscriptionId);
    const readAt = new Date();
    const subscription = await this.readLiveSubscription(subscriptionId);
    const ended = hasSubscriptionEnded(subscription);
    if (known && ended) {
      await this.endSubscription(subscriptionId, subscription);
      return { handled: true };
    }
    if (ended) return { handled: true };
    if (known) {
      await this.repository.updatePlanFromLiveRead(
        known.id,
        {
          status: stripeStatus(subscription.status),
          effective_until: subscription.cancel_at_period_end ? getSubscriptionPeriodEnd(subscription) : null,
          stripe_customer_id: idOf(subscription.customer) || known.stripe_customer_id,
        },
        readAt
      );
      return { handled: true };
    }

    const accountId = subscription.metadata?.accountId || accountIdHint;
    if (!accountId) {
      console.error("Website plan webhook: the subscription has no account.", { subscriptionId });
      return { handled: true };
    }
    if (!(await this.isEliteOfAccount(accountId, subscription))) {
      console.error("Website plan webhook: the subscription is not an Elite plan of this account.", {
        subscriptionId,
        accountId,
      });
      return { handled: true };
    }

    await this.activateEliteFromSubscription(accountId, subscription, null, readAt);
    const afterActivation = await this.readLiveSubscription(subscriptionId);
    if (hasSubscriptionEnded(afterActivation)) await this.endSubscription(subscriptionId, afterActivation);
    return { handled: true };
  }

  async endSubscription(subscriptionId, subscription) {
    await this.repository.expireSubscriptionAndCreateEssentials(
      subscriptionId,
      fromUnix(subscription?.ended_at) || new Date()
    );
  }

  async isEliteOfAccount(accountId, subscription) {
    const elitePriceId = String(process.env.DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID || "").trim();
    const priceIds = (subscription.items?.data ?? []).map((item) => idOf(item?.price));
    const customerId = idOf(subscription.customer);
    if (!elitePriceId || !priceIds.includes(elitePriceId) || !customerId) return false;

    const latest = await this.repository.findLatestByAccountId(accountId);
    if (latest?.stripe_customer_id === customerId) return true;
    return (await this.stripeRepository.findAccountIdOfCustomer(customerId)) === accountId;
  }

  async readLiveSubscription(subscriptionId) {
    try {
      return await this.stripeRepository.getSubscription(subscriptionId);
    } catch (error) {
      if (error?.code !== "resource_missing") throw error;
      console.error("Website plan webhook: the subscription does not exist in Stripe.", { subscriptionId });
      return null;
    }
  }

  async activateEliteFromSubscription(accountId, subscription, stripeCustomerId = null, readAt = new Date()) {
    if (!accountId || !subscription?.id) {
      throw serviceError("Stripe subscription is missing required plan data.");
    }

    const status = stripeStatus(subscription.status);
    const effectiveFrom = getSubscriptionPeriodStart(subscription) || new Date();
    const effectiveUntil = subscription.cancel_at_period_end
      ? getSubscriptionPeriodEnd(subscription)
      : null;
    const subscriptionId = String(subscription.id);
    const customerId = stripeCustomerId || (subscription.customer ? String(subscription.customer) : null);

    const existing = await this.repository.findByStripeSubscriptionId(subscriptionId);
    if (existing) {
      await this.repository.updatePlanFromLiveRead(
        existing.id,
        {
          status,
          effective_until: subscription.cancel_at_period_end ? effectiveUntil : null,
          stripe_customer_id: customerId,
        },
        readAt
      );
      return existing;
    }

    if (status === "INCOMPLETE") {
      return null;
    }

    if (status === "CANCELLED") {
      return this.repository.expireSubscriptionAndCreateEssentials(subscriptionId, effectiveFrom);
    }

    const { kept, endedSubscriptionId } = await this.findOtherSubscriptionPlan(accountId, subscriptionId);
    if (kept) return this.keepFirstSubscription(accountId, subscriptionId, kept);

    const configuredPriceCents = getConfiguredElitePriceCents();
    if (!configuredPriceCents) {
      throw serviceError("Elite plan price is not configured.", 503);
    }

    try {
      return await this.repository.activatePaidPlan({
        liveReadAt: readAt,
        accountId,
        plan: WEBSITE_PLAN_NAMES.ELITE,
        priceCents: configuredPriceCents,
        currency: DEFAULT_CURRENCY,
        billingFrequency: DEFAULT_BILLING_FREQUENCY,
        status,
        effectiveFrom,
        effectiveUntil,
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscriptionId,
        replaceableSubscriptionId: endedSubscriptionId,
      });
    } catch (error) {
      if (error?.code === PAID_PLAN_OF_OTHER_SUBSCRIPTION) {
        return this.keepFirstSubscription(accountId, subscriptionId, error.plan);
      }
      if (String(error?.code || "") === "23505") {
        const raced = await this.repository.findByStripeSubscriptionId(subscriptionId);
        if (raced) return raced;
      }
      throw error;
    }
  }

  async findOtherSubscriptionPlan(accountId, subscriptionId) {
    const current = await this.repository.findCurrentPaidByAccountId(accountId);
    const otherSubscriptionId = current?.stripe_subscription_id;
    if (!otherSubscriptionId || otherSubscriptionId === subscriptionId) return {};
    const other = await this.stripeRepository.getSubscription(otherSubscriptionId);
    return CURRENT_SUBSCRIPTION_STATUSES.has(String(other?.status || ""))
      ? { kept: current }
      : { endedSubscriptionId: otherSubscriptionId };
  }

  keepFirstSubscription(accountId, subscriptionId, kept) {
    console.error("Website Elite: a second subscription for one account was not activated.", {
      accountId,
      subscriptionId,
      keptSubscriptionId: kept.stripe_subscription_id,
    });
    return kept;
  }
}
