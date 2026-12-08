import Database from "database";
import { Stripe_Connected_Accounts } from "database/models/Stripe_Connected_Accounts";
import { Standalone_Site_Domain } from "database/models/Standalone_Site_Domain";
import StripeRepository from "./stripeRepository.js";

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
    const row = await client
      .getRepository(Standalone_Site_Domain)
      .createQueryBuilder("domain")
      .select(["domain.domain"])
      .where("domain.site_id = :siteId", { siteId })
      .andWhere("domain.status = :status", { status: "ACTIVE" })
      .orderBy("domain.is_primary", "DESC")
      .addOrderBy("domain.created_at", "ASC")
      .getOne();
    return row?.domain ? `https://${row.domain}` : null;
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

  async expireSession(sessionId) {
    const stripe = await this.getStripe();
    return stripe.checkout.sessions.expire(sessionId);
  }
}

export default SiteCheckoutRepository;
