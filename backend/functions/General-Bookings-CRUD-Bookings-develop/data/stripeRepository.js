import Stripe from "stripe";
import { createHash, randomUUID } from "node:crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import NotFoundException from "../util/exception/NotFoundException.js";
import SystemManagerRepository from "./systemManagerRepository.js";
import CalculateTotalRate from "../util/calcuateTotalRate.js";
import { Payment } from "database/models/Payment";
import Database from "database";
import { Booking } from "database/models/Booking";
import { Stripe_Connected_Accounts } from "database/models/Stripe_Connected_Accounts";

const systemManagerRepository = new SystemManagerRepository();
const AWAITING_PAYMENT_STATUS = "Awaiting Payment";
const STRIPE_MODES = new Set(["live", "test"]);
const STRIPE_MODE = String(process.env.STRIPE_MODE || "live")
  .trim()
  .toLowerCase();
if (!STRIPE_MODES.has(STRIPE_MODE)) {
  throw new Error(`Unsupported STRIPE_MODE: "${STRIPE_MODE}". Expected "live" or "test".`);
}

const STRIPE_SECRET_PARAMETER = `/stripe/keys/secret/${STRIPE_MODE}`;
const useFakeStripe = process.env.TEST === "true" && !process.env.STRIPE_MODE;
const stripePromise = useFakeStripe
  ? Promise.resolve({
    paymentIntents: {
      create: async () => ({
        id: `test_${randomUUID()}`,
        client_secret: `test_secret_${randomUUID()}`,
      }),
    },
  })
  : systemManagerRepository
    .getSystemManagerParameter(STRIPE_SECRET_PARAMETER)
    .then((secret) => new Stripe(secret));

const client = new DynamoDBClient({ region: "eu-north-1" });

class StripeRepository {
  getClient() {
    return stripePromise;
  }

  async createPaymentIntent(account_id, propertyId, dates, bookingId, { attemptId = randomUUID() } = {}) {
    try {
      if (!account_id || !propertyId || !dates) {
        console.error(`accountId ${account_id}, property_id ${propertyId}, or dates ${dates} are NaN.`);
        throw new NotFoundException(
          "account_id, propertyId, or dates is missing. This information is needed to create a PaymentIntent.",
        );
      }

      const stripe = await stripePromise;

      const { hostCents, platformCents, totalCents } = await CalculateTotalRate(propertyId, dates);

      const paymentIntentParameters = {
        amount: Math.round(totalCents),
        currency: "eur",
        payment_method_types: ["card", "ideal", "klarna"],
        transfer_data: {
          destination: account_id,
        },
        application_fee_amount: Math.round(platformCents),
        metadata: {
          propertyId,
          dates: JSON.stringify(dates),
          bookingId,
        },
      };
      const requestFingerprint = createHash("sha256")
        .update(JSON.stringify(paymentIntentParameters))
        .digest("hex");

      const paymentIntent = await stripe.paymentIntents.create(paymentIntentParameters, {
        idempotencyKey: "booking-payment-" + requestFingerprint + "-" + attemptId,
      });

      return {
        stripePaymentId: paymentIntent.id,
        stripeClientSecret: paymentIntent.client_secret,
        breakdown: {
          customerPays: totalCents,
          hostReceives: hostCents,
          platformFeeGross: platformCents,
        },
      };
    } catch (error) {
      console.error("Error creating payment intent:", {
        code: error?.code || error?.type || error?.name || "PAYMENT_INTENT_CREATE_FAILED",
        message: error?.message,
      });
      throw error;
    }
  }

  // --------
  // Query table "stripe-connected-accounts" and find their respective
  // stripe account_id, and give it back.
  // --------
  async getStripeAccountId(userId) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Stripe_Connected_Accounts)
      .createQueryBuilder("stripe_connectedaccounts")
      .select(["stripe_connectedaccounts.account_id"])
      .where("stripe_connectedaccounts.user_id = :user_id", { user_id: userId })
      .getOne();

    if (!query?.account_id) {
      throw new NotFoundException("No stripeaccount for userid!");
    }
    return query.account_id;
  }

  async addPaymentToTable(paymentData) {
    const client = await Database.getInstance();
    await client
      .createQueryBuilder()
      .insert()
      .into(Payment)
      .values({
        stripepaymentid: paymentData.stripePaymentId,
        stripeclientsecret: paymentData.stripeClientSecret,
      })
      .orIgnore()
      .execute();

    try {
      await this.getPaymentByPaymentId(paymentData.stripePaymentId);
    } catch (error) {
      console.error("Something unexpected happenend attempting to save the payment information.");
      throw new NotFoundException(`Unable to save payment data in the table. 
        Attempted to query ${paymentData.stripePaymentId} but no results were returned.`);
    }
  }

  async getPaymentByPaymentId(stripePaymentId) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Payment)
      .createQueryBuilder("payment")
      .where("payment.stripepaymentid = :stripepaymentid", { stripepaymentid: stripePaymentId })
      .getOne();

    if (!query) {
      throw new NotFoundException("Payment not found.");
    } else {
      return query;
    }
  }

  async getPaymentIntentByPaymentId(paymentId) {
    try {
      const stripe = await stripePromise;
      const paymentIntent = await stripe.paymentIntents.retrieve(paymentId);
      return paymentIntent ? paymentIntent : null;
    } catch (error) {
      console.error(error);
      throw new NotFoundException("PaymentIntentNotFound.");
    }
  }

  async getPaymentIntentAmount(propertyId, dates, bookingId) {
    if (bookingId) {
      const database = await Database.getInstance();
      const booking = await database.getRepository(Booking).findOneBy({ id: bookingId });
      if (
        booking?.booking_source === "STANDALONE_SITE" &&
        booking.commissionable_accommodation_cents !== null &&
        booking.commissionable_accommodation_cents !== undefined
      ) {
        const totalCents = Math.round(Number(booking.total_price) * 100);
        if (!Number.isSafeInteger(totalCents) || totalCents < 0) {
          throw new Error("The current booking amount could not be verified.");
        }
        return totalCents;
      }
    }

    const { totalCents } = await CalculateTotalRate(propertyId, dates);
    return Math.round(totalCents);
  }

  async cancelPaymentIntent(paymentId) {
    const stripe = await stripePromise;
    return stripe.paymentIntents.cancel(paymentId);
  }

  async updatePaymentId(bookingId, stripePaymentId, totalCents = null, { expectedPaymentId = null } = {}) {
    const client = await Database.getInstance();
    const updateObject = { paymentid: stripePaymentId };

    if (totalCents !== null && totalCents !== undefined) {
      const parsedTotalCents =
        typeof totalCents === "number"
          ? totalCents
          : typeof totalCents === "string" && totalCents.trim()
            ? Number(totalCents)
            : Number.NaN;
      const roundedTotalCents = Number.isFinite(parsedTotalCents) ? Math.round(parsedTotalCents) : Number.NaN;

      if (Number.isSafeInteger(roundedTotalCents) && roundedTotalCents >= 0) {
        updateObject.total_price = roundedTotalCents / 100;
        updateObject.total_price_minor = String(roundedTotalCents);
      } else {
        console.warn(JSON.stringify({
          event: "BOOKING_TOTAL_CENTS_INVALID",
          bookingId,
        }));
      }
    }

    const allowedPaymentIds = expectedPaymentId
      ? ["paymentid = :expectedPaymentId", "paymentid = :stripePaymentId"]
      : ["paymentid IS NULL", "paymentid = :failedPaymentId", "paymentid = :stripePaymentId"];
    const parameters = {
      id: bookingId,
      stripePaymentId,
      awaitingPaymentStatus: AWAITING_PAYMENT_STATUS,
    };
    if (expectedPaymentId) {
      parameters.expectedPaymentId = expectedPaymentId;
    } else {
      parameters.failedPaymentId = "FAILED: ";
    }

    const updateQuery = client
      .createQueryBuilder()
      .update(Booking)
      .set(updateObject)
      .where("id = :id", { id: bookingId });

    if (typeof updateQuery.andWhere === "function") {
      updateQuery.andWhere("status = :awaitingPaymentStatus AND (" + allowedPaymentIds.join(" OR ") + ")", parameters);
    }

    const result = await updateQuery.execute();

    return Number(result?.affected || 0) > 0;
  }

  async clearPaymentId(bookingId, paymentId) {
    const client = await Database.getInstance();
    return client
      .createQueryBuilder()
      .update(Booking)
      .set({ paymentid: "FAILED: " })
      .where("id = :bookingId", { bookingId })
      .andWhere("paymentid = :paymentId", { paymentId })
      .execute();
  }
}

export default StripeRepository;
