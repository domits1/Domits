import { Repository } from "../../data/repository.js";
import AuthManager from "../../auth/authManager.js";
import Stripe from "stripe";
import "dotenv/config";

const toUnixSeconds = (date) => Math.floor(date.getTime() / 1000);

const toRevenueResult = (cents) => ({
  totalRevenue: cents / 100,
  formattedTotalRevenue: (cents / 100).toLocaleString("de-DE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }),
});

export class PaymentsService {
  constructor() {
    this.stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    this.repository = new Repository();
    this.authManager = new AuthManager();
  }

  async _findStripeAccountId(event) {
    const token = event.headers.Authorization;
    if (!token) throw new Error("Authorization token is missing");

    const { sub: cognitoUserId } = await this.authManager.authenticateUser(token);
    if (!cognitoUserId) throw new Error("User ID is missing");

    const stripeAccount = await this.repository.getExistingStripeRevenueAccount(cognitoUserId);
    return stripeAccount?.account_id ?? null;
  }

  async _listHostTransfers(accountId, start, end) {
    const params = {
      destination: accountId,
      limit: 100,
      expand: [
        "data.source_transaction",
        "data.source_transaction.balance_transaction",
        "data.source_transaction.application_fee",
        "data.source_transaction.payment_intent",
      ],
    };

    if (start || end) {
      params.created = {};
      if (start) params.created.gte = toUnixSeconds(start);
      if (end) params.created.lte = toUnixSeconds(end);
    }

    const transfers = [];
    for await (const tr of this.stripe.transfers.list(params)) {
      const charge = tr.source_transaction;
      const appFee = charge.application_fee;
      const customerPaid = charge.amount;
      const platformFeeGross = appFee.amount;
      transfers.push({ created: tr.created, hostReceives: customerPaid - platformFeeGross });
    }
    return transfers;
  }

  async getTotalHostRevenue(event, start = null, end = null) {
    const accountId = await this._findStripeAccountId(event);
    if (!accountId) {
      return {
        totalRevenue: null,
        formattedTotalRevenue: null,
        error: "Stripe not configured",
      };
    }

    const transfers = await this._listHostTransfers(accountId, start, end);
    const totalCents = transfers.reduce((sum, transfer) => sum + transfer.hostReceives, 0);
    return toRevenueResult(totalCents);
  }

  async getHostRevenueByMonth(event, year) {
    const accountId = await this._findStripeAccountId(event);
    if (!accountId) return null;

    const transfers = await this._listHostTransfers(
      accountId,
      new Date(year, 0, 1),
      new Date(year, 11, 31, 23, 59, 59, 999)
    );

    const centsByMonth = Array(12).fill(0);
    for (const { created, hostReceives } of transfers) {
      centsByMonth[new Date(created * 1000).getMonth()] += hostReceives;
    }
    return centsByMonth.map(toRevenueResult);
  }
}
