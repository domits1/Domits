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
import { calculateDirectBookingCommission, STANDALONE_SITE_BOOKING_SOURCE } from "../util/directBookingCommission.js";

const systemManagerRepository = new SystemManagerRepository();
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
  constructor({ databaseProvider = () => Database.getInstance(), stripeProvider = () => stripePromise, clock = () => new Date() } = {}) {
    this.databaseProvider = databaseProvider;
    this.stripeProvider = stripeProvider;
    this.clock = clock;
  }

  getClient() {
    return this.stripeProvider();
  }

  async getDirectBookingCommission(bookingId, hostId) {
    const database = await this.databaseProvider();
    const booking = await database.getRepository(Booking).findOneBy({ id: bookingId });
    if (!booking) throw new NotFoundException("Booking not found.");
    if (hostId && booking.hostid !== hostId) throw new NotFoundException("Booking host does not match the payment host.");
    return await this.calculateBookingCommission(database, booking);
  }

  async calculateBookingCommission(database, booking) {
    if (booking.booking_source !== STANDALONE_SITE_BOOKING_SOURCE) return null;
    const commissionableAccommodationCents = Number(booking.commissionable_accommodation_cents);
    const storedRate = Number(booking.commission_rate);
    const storedAmount = Number(booking.commission_amount_cents);
    const storedAnnualRevenue = Number(booking.commission_annual_revenue_cents);
    const storedYear = Number(booking.commission_year);
    if (
      Number.isFinite(storedRate) &&
      Number.isSafeInteger(storedAmount) &&
      Number.isSafeInteger(storedAnnualRevenue) &&
      Number.isSafeInteger(storedYear)
    ) {
      const rateBasisPoints = Math.round(storedRate * 10_000);
      if ([490, 450, 390].includes(rateBasisPoints) && Number.isSafeInteger(commissionableAccommodationCents) && commissionableAccommodationCents > 0) {
        return {
          rate: storedRate,
          rateBasisPoints,
          commissionAmountCents: storedAmount,
          annualRevenueCents: storedAnnualRevenue,
          year: storedYear,
          commissionableAccommodationCents,
        };
      }
    }
    if (!Number.isSafeInteger(commissionableAccommodationCents) || commissionableAccommodationCents <= 0) {
      throw new Error("Direct Booking Website booking has an invalid commissionable accommodation amount.");
    }

    const year = this.clock().getUTCFullYear();
    const yearStart = Date.UTC(year, 0, 1);
    const nextYearStart = Date.UTC(year + 1, 0, 1);
    const revenueResult = await database
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .select("COALESCE(SUM(booking.commissionable_accommodation_cents), 0)", "annual_revenue_cents")
      .where("booking.hostid = :hostId", { hostId: booking.hostid })
      .andWhere("booking.booking_source = :bookingSource", { bookingSource: STANDALONE_SITE_BOOKING_SOURCE })
      .andWhere("booking.status = :status", { status: "Paid" })
      .andWhere("booking.paid_at >= :yearStart", { yearStart })
      .andWhere("booking.paid_at < :nextYearStart", { nextYearStart })
      .andWhere("booking.id <> :bookingId", { bookingId: booking.id })
      .andWhere("booking.commissionable_accommodation_cents IS NOT NULL")
      .getRawOne();

    const annualRevenueBeforeBookingCents = Number(revenueResult?.annual_revenue_cents ?? 0);
    return {
      ...calculateDirectBookingCommission({
        annualRevenueBeforeBookingCents,
        commissionableAccommodationCents,
      }),
      year,
      commissionableAccommodationCents,
    };
  }

  async createPaymentIntent(account_id, propertyId, dates, bookingId, { hostId, commission: commissionOverride = null, attemptId = randomUUID() } = {}) {
    if (!account_id || !propertyId || !dates || !bookingId) {
      throw new NotFoundException("account_id, propertyId, dates, or bookingId is missing.");
    }

    const stripe = await this.stripeProvider();
    const database = await this.databaseProvider();
    const booking = await database.getRepository(Booking).findOneBy({ id: bookingId });
    if (!booking) throw new NotFoundException("Booking not found.");
    if (hostId && booking.hostid !== hostId) {
      throw new NotFoundException("Booking host does not match the payment host.");
    }

    let hostCents;
    let platformCents;
    let totalCents;
    let commission = null;
    const metadata = { propertyId, dates: JSON.stringify(dates), bookingId };

    const hasCommissionableAccommodation =
      booking.commissionable_accommodation_cents !== null &&
      booking.commissionable_accommodation_cents !== undefined;
    if (booking.booking_source === STANDALONE_SITE_BOOKING_SOURCE && hasCommissionableAccommodation) {
      const commissionableAccommodationCents = Number(booking.commissionable_accommodation_cents);
      const storedTotalCents = booking.total_price_minor !== null && booking.total_price_minor !== undefined
        ? Number(booking.total_price_minor)
        : Math.round(Number(booking.total_price) * 100);
      if (
        !Number.isSafeInteger(commissionableAccommodationCents) ||
        commissionableAccommodationCents <= 0 ||
        !Number.isSafeInteger(storedTotalCents) ||
        storedTotalCents <= 0 ||
        storedTotalCents < commissionableAccommodationCents
      ) {
        throw new Error("Direct Booking Website booking has an invalid persisted quote.");
      }

      commission = commissionOverride || await this.calculateBookingCommission(database, booking);
      if (
        !commission ||
        !Number.isSafeInteger(commission.commissionAmountCents) ||
        commission.commissionAmountCents < 0 ||
        commission.commissionAmountCents > storedTotalCents ||
        !Number.isSafeInteger(commission.annualRevenueCents) ||
        !Number.isInteger(commission.rateBasisPoints) ||
        ![490, 450, 390].includes(commission.rateBasisPoints) ||
        commission.commissionableAccommodationCents !== commissionableAccommodationCents ||
        !Number.isSafeInteger(commission.year)
      ) {
        throw new Error("Direct Booking Website commission could not be verified.");
      }
      totalCents = storedTotalCents;
      platformCents = commission.commissionAmountCents;
      hostCents = totalCents - platformCents;
      Object.assign(metadata, {
        bookingSource: STANDALONE_SITE_BOOKING_SOURCE,
        commissionRateBasisPoints: String(commission.rateBasisPoints),
        commissionAmountCents: String(commission.commissionAmountCents),
        commissionableAccommodationCents: String(commissionableAccommodationCents),
        annualRevenueCents: String(commission.annualRevenueCents),
        commissionYear: String(commission.year),
      });
    } else {
      const breakdown = await CalculateTotalRate(propertyId, dates);
      hostCents = breakdown.hostCents;
      platformCents = breakdown.platformCents;
      totalCents = breakdown.totalCents;
    }

    if (
      !Number.isSafeInteger(totalCents) ||
      !Number.isSafeInteger(hostCents) ||
      !Number.isSafeInteger(platformCents) ||
      totalCents <= 0 ||
      hostCents < 0 ||
      platformCents < 0
    ) {
      throw new Error("Payment amounts must be non-negative integer cents.");
    }

    const paymentIntentParameters = {
      amount: totalCents,
      currency: "eur",
      payment_method_types: ["card", "ideal", "klarna"],
      transfer_data: { destination: account_id },
      application_fee_amount: platformCents,
      metadata,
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
      ...(commission ? { commission } : {}),
    };
  }
  // --------
  // Query table "stripe-connected-accounts" and find their respective
  // stripe account_id, and give it back.
  // --------
  async getStripeAccountId(userId) {
    const client = await this.databaseProvider();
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
      const stripe = await this.stripeProvider();
      const paymentIntent = await stripe.paymentIntents.retrieve(paymentId);
      return paymentIntent ? paymentIntent : null;
    } catch (error) {
      console.error(error);
      throw new NotFoundException("PaymentIntentNotFound.");
    }
  }

  async getPaymentIntentAmount(propertyId, dates, bookingId) {
    if (bookingId) {
      const database = await this.databaseProvider();
      const booking = await database.getRepository(Booking).findOneBy({ id: bookingId });
      if (
        booking?.booking_source === STANDALONE_SITE_BOOKING_SOURCE &&
        booking.commissionable_accommodation_cents !== null &&
        booking.commissionable_accommodation_cents !== undefined
      ) {
        const totalCents =
          booking.total_price_minor !== null && booking.total_price_minor !== undefined
            ? Number(booking.total_price_minor)
            : Math.round(Number(booking.total_price) * 100);
        if (!Number.isSafeInteger(totalCents) || totalCents <= 0) {
          throw new Error("The current booking amount could not be verified.");
        }
        return totalCents;
      }
    }

    const { totalCents } = await CalculateTotalRate(propertyId, dates);
    const roundedTotalCents = Math.round(totalCents);
    if (!Number.isSafeInteger(roundedTotalCents) || roundedTotalCents < 0) {
      throw new Error("The current booking amount could not be verified.");
    }
    return roundedTotalCents;
  }

  async cancelPaymentIntent(paymentId) {
    const stripe = await this.stripeProvider();
    return stripe.paymentIntents.cancel(paymentId);
  }

  async updatePaymentId(bookingId, stripePaymentId, totalCents = null, { expectedPaymentId = null, commission = null } = {}) {
    const client = await this.databaseProvider();
    const updateObject = { paymentid: stripePaymentId };
    if (commission) {
      updateObject.commission_rate = commission.rate;
      updateObject.commission_amount_cents = String(commission.commissionAmountCents);
      updateObject.commission_annual_revenue_cents = String(commission.annualRevenueCents);
      updateObject.commission_year = commission.year;
    }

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

    updateQuery.andWhere("(" + allowedPaymentIds.join(" OR ") + ")", parameters);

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
