import { createHash } from "node:crypto";
import Stripe from "stripe";

const CUSTOMER_ACCOUNT_KEY = "domitsWebsiteAccountId";
const quoteForSearch = (value) => String(value).replaceAll("\\", "\\\\").replaceAll("'", "\\'");
const IDEMPOTENCY_WINDOW_MS = 10 * 60 * 1000;
const idempotencyKeyFor = (purpose, ...parts) =>
  `domits-website-${purpose}-${parts.join("-")}-${Math.floor(Date.now() / IDEMPOTENCY_WINDOW_MS)}`;

export class DirectBookingWebsiteStripeRepository {
  stripe = null;

  getStripeClient() {
    if (!this.stripe) {
      const secret = String(process.env.STRIPE_SECRET_KEY || "").trim();
      if (!secret) {
        const error = new Error("STRIPE_SECRET_KEY is not configured.");
        error.statusCode = 500;
        throw error;
      }
      this.stripe = new Stripe(secret);
    }
    return this.stripe;
  }

  async findWebsiteCustomer(accountId) {
    const result = await this.getStripeClient().customers.search({
      query: `metadata['${CUSTOMER_ACCOUNT_KEY}']:'${quoteForSearch(accountId)}'`,
      limit: 1,
    });
    return result?.data?.[0] ?? null;
  }

  async createWebsiteCustomer({ accountId, email }) {
    const emailKey = createHash("sha256")
      .update(String(email || ""))
      .digest("hex")
      .slice(0, 16);
    return this.getStripeClient().customers.create(
      { email: email || undefined, metadata: { [CUSTOMER_ACCOUNT_KEY]: accountId } },
      { idempotencyKey: `domits-website-customer-${accountId}-${emailKey}` }
    );
  }

  async getTaxRate(taxRateId) {
    return this.getStripeClient().taxRates.retrieve(taxRateId);
  }

  async listSubscriptions(customerId) {
    const subscriptions = [];
    let page;
    do {
      const after = subscriptions.at(-1)?.id;
      const params = { customer: customerId, status: "all", limit: 100, ...(after && { starting_after: after }) };
      page = await this.getStripeClient().subscriptions.list(params);
      subscriptions.push(...(page?.data ?? []));
    } while (page?.has_more && page.data.length > 0);
    return subscriptions;
  }

  async listOpenCheckoutSessions(customerId) {
    const result = await this.getStripeClient().checkout.sessions.list({
      customer: customerId,
      status: "open",
      limit: 100,
    });
    return result?.data ?? [];
  }

  async expireCheckoutSession(sessionId) {
    return this.getStripeClient().checkout.sessions.expire(sessionId);
  }

  async createEliteCheckoutSession({ accountId, customerId, priceId, taxRateId, successUrl, cancelUrl }) {
    if (!priceId || !taxRateId || !successUrl || !cancelUrl) {
      const error = new Error(
        "DIRECT_BOOKING_WEBSITE_ELITE_PRICE_ID, DIRECT_BOOKING_WEBSITE_ELITE_TAX_RATE_ID, DIRECT_BOOKING_WEBSITE_STRIPE_SUCCESS_URL and DIRECT_BOOKING_WEBSITE_STRIPE_CANCEL_URL must be configured."
      );
      error.statusCode = 500;
      throw error;
    }

    const session = {
      mode: "subscription",
      payment_method_types: ["card"],
      customer: customerId,
      client_reference_id: accountId,
      line_items: [{ price: priceId, quantity: 1, tax_rates: [taxRateId] }],
      metadata: { accountId, plan: "elite", taxRateId },
      subscription_data: { metadata: { accountId, plan: "elite" } },
      success_url: successUrl,
      cancel_url: cancelUrl,
    };
    return this.getStripeClient().checkout.sessions.create(session, {
      idempotencyKey: idempotencyKeyFor("elite-checkout", accountId, taxRateId),
    });
  }

  async createBillingPortalSession({ customerId, returnUrl }) {
    return this.getStripeClient().billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
  }

  async getSubscription(subscriptionId) {
    return this.getStripeClient().subscriptions.retrieve(subscriptionId);
  }

  async cancelSubscriptionAtPeriodEnd(subscriptionId) {
    return this.getStripeClient().subscriptions.update(subscriptionId, { cancel_at_period_end: true });
  }

  async resumeSubscription(subscriptionId) {
    return this.getStripeClient().subscriptions.update(subscriptionId, { cancel_at_period_end: false });
  }

  async constructWebhookEvent(payload, signature, secret) {
    if (!secret) {
      const error = new Error("STRIPE_WEBHOOK_SECRET is not configured.");
      error.statusCode = 500;
      throw error;
    }
    return this.getStripeClient().webhooks.constructEvent(payload, signature, secret);
  }

  async findAccountIdOfCustomer(customerId) {
    const customer = await this.getStripeClient().customers.retrieve(customerId);
    return customer?.metadata?.domitsWebsiteAccountId ?? null;
  }
}
