import Database from "database";
import { Stripe_Connected_Accounts } from "database/models/Stripe_Connected_Accounts";
import StripeRepository from "./stripeRepository.js";
import { qualifyTableName } from "./propertyRepository.js";

class SiteCheckoutRepository {
  constructor({ getStripe = () => new StripeRepository().getClient() } = {}) {
    this.getStripe = getStripe;
  }

  async findConnectedAccountId(hostId) {
    const client = await Database.getInstance();
    const row = await client
      .getRepository(Stripe_Connected_Accounts)
      .createQueryBuilder("account")
      .select(["account.account_id"])
      .where("account.user_id = :hostId", { hostId })
      .getOne();
    return row?.account_id || null;
  }

  async findSiteUrl(siteId) {
    const client = await Database.getInstance();
    const rows = await client.query(
      `SELECT domain, status, domain_type FROM ${qualifyTableName(client, "standalone_site_domain")}
       WHERE site_id = $1 AND status IN ('ACTIVE', 'PENDING')
       ORDER BY is_primary DESC, created_at ASC`,
      [siteId]
    );
    const served = rows.find((row) => row.status === "ACTIVE") ?? rows.find((row) => row.domain_type === "FALLBACK");
    return served?.domain ? `https://${served.domain}` : null;
  }

  async retrieveAccount(accountId) {
    const stripe = await this.getStripe();
    return stripe.accounts.retrieve(accountId);
  }

  async createSession(params, { idempotencyKey }) {
    const stripe = await this.getStripe();
    return stripe.checkout.sessions.create(params, { idempotencyKey });
  }

  async retrieveSession(sessionId) {
    const stripe = await this.getStripe();
    return stripe.checkout.sessions.retrieve(sessionId);
  }

  async retrievePaymentIntent(paymentIntentId) {
    const stripe = await this.getStripe();
    return stripe.paymentIntents.retrieve(paymentIntentId);
  }

  async expireSession(sessionId) {
    const stripe = await this.getStripe();
    return stripe.checkout.sessions.expire(sessionId);
  }
}

export default SiteCheckoutRepository;
