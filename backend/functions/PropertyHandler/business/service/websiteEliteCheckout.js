export const ELITE_ALREADY_SUBSCRIBED =
  "You already have an Elite subscription. It can take a minute before it shows here, so refresh this page instead of paying again.";
export const ELITE_CHECKOUT_UNAVAILABLE = "We could not start the checkout with Stripe. Please try again in a moment.";
const ELITE_CHECKOUT_NOT_CONFIGURED = "Elite checkout is not fully configured yet.";
export const CURRENT_SUBSCRIPTION_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);

const ELITE_VAT_PERCENTAGE = 21;

const serviceError = (message, statusCode) => Object.assign(new Error(message), { statusCode });

const isVatOnTopOfPrice = (taxRate) =>
  taxRate?.active === true && taxRate?.inclusive === false && Number(taxRate?.percentage) === ELITE_VAT_PERCENTAGE;

const isEliteSessionOf = (accountId) => (session) =>
  session?.metadata?.accountId === accountId && session?.metadata?.plan === "elite" && Boolean(session?.url);

const withTaxRate = (taxRateId) => (session) => session?.metadata?.taxRateId === taxRateId;

const oldestFirst = (left, right) =>
  Number(left.created || 0) - Number(right.created || 0) || String(left.id).localeCompare(String(right.id));

export class WebsiteEliteCheckout {
  constructor(stripeRepository) {
    this.stripe = stripeRepository;
  }

  async start({ accountId, email, knownCustomerId, priceId, taxRateId, successUrl, cancelUrl }) {
    if (!priceId || !taxRateId || !successUrl || !cancelUrl) {
      throw serviceError(ELITE_CHECKOUT_NOT_CONFIGURED, 503);
    }
    const taxRate = await this.stripeStep("read tax rate", accountId, () => this.stripe.getTaxRate(taxRateId));
    if (!isVatOnTopOfPrice(taxRate)) {
      console.error("Website Elite checkout: the tax rate is not an active 21% rate on top of the price.", {
        accountId,
        taxRateId,
      });
      throw serviceError(ELITE_CHECKOUT_NOT_CONFIGURED, 503);
    }

    const customerId = await this.customerFor({ accountId, email, knownCustomerId });
    const subscriptions = await this.stripeStep("list subscriptions", accountId, () =>
      this.stripe.listSubscriptions(customerId)
    );
    if (subscriptions.some((subscription) => CURRENT_SUBSCRIPTION_STATUSES.has(subscription?.status))) {
      throw serviceError(ELITE_ALREADY_SUBSCRIBED, 409);
    }

    const open = await this.openEliteSessions(customerId, accountId, taxRateId);
    if (open.length > 0) return this.keepOldest(open, accountId);

    const created = await this.stripeStep("create session", accountId, () =>
      this.stripe.createEliteCheckoutSession({ accountId, customerId, priceId, taxRateId, successUrl, cancelUrl })
    );
    let afterCreate;
    try {
      afterCreate = (await this.stripe.listOpenCheckoutSessions(customerId))
        .filter(isEliteSessionOf(accountId))
        .filter(withTaxRate(taxRateId));
    } catch (error) {
      console.error("Website Elite checkout: the open sessions could not be read after creating one.", {
        accountId,
        sessionId: created.id,
        message: error?.message,
      });
      return created;
    }
    return afterCreate.length > 0 ? this.keepOldest(afterCreate, accountId) : created;
  }

  async customerFor({ accountId, email, knownCustomerId }) {
    if (knownCustomerId) return knownCustomerId;
    const found = await this.stripeStep("search customer", accountId, () => this.stripe.findWebsiteCustomer(accountId));
    if (found?.id) return found.id;
    const created = await this.stripeStep("create customer", accountId, () =>
      this.stripe.createWebsiteCustomer({ accountId, email })
    );
    return created.id;
  }

  async openEliteSessions(customerId, accountId, taxRateId) {
    const sessions = await this.stripeStep("list open sessions", accountId, () =>
      this.stripe.listOpenCheckoutSessions(customerId)
    );
    const elite = sessions.filter(isEliteSessionOf(accountId));
    const withoutVat = elite.filter((session) => !withTaxRate(taxRateId)(session));
    await Promise.all(
      withoutVat.map((session) =>
        this.stripeStep("expire session without the tax rate", accountId, () =>
          this.stripe.expireCheckoutSession(session.id)
        )
      )
    );
    return elite.filter(withTaxRate(taxRateId));
  }

  async keepOldest(sessions, accountId) {
    const [kept, ...extra] = [...sessions].sort(oldestFirst);
    await this.expireSessions(extra, accountId);
    return kept;
  }

  async expireSessions(sessions, accountId) {
    await Promise.all(
      sessions.map(async (session) => {
        try {
          await this.stripe.expireCheckoutSession(session.id);
        } catch (error) {
          console.error("Website Elite checkout: an extra open session could not be expired.", {
            accountId,
            sessionId: session.id,
            message: error?.message,
          });
        }
      })
    );
  }

  async stripeStep(step, accountId, run) {
    try {
      return await run();
    } catch (error) {
      console.error("Website Elite checkout: a Stripe call failed.", {
        step,
        accountId,
        type: error?.type,
        code: error?.code,
        message: error?.message,
      });
      throw serviceError(ELITE_CHECKOUT_UNAVAILABLE, 502);
    }
  }
}
