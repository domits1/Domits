#!/usr/bin/env node

import { fetchStripeSecret, parseBackfillArgs, runBackfill } from "./lib/backfillCli.js";
import { backfillDirectBookingFromPaymentIntent } from "./lib/bookingMoneyBackfill.js";
import Database from "database";
import { Booking } from "database/models/Booking";
import Stripe from "stripe";

async function main() {
  const { commit, limit } = parseBackfillArgs();
  console.info(`Backfill direct EUR booking totals from successful Stripe PaymentIntents - commit=${commit} limit=${limit ?? "none"}`);

  const client = await Database.getInstance();
  let query = client
    .getRepository(Booking)
    .createQueryBuilder("booking")
    .where("LOWER(COALESCE(booking.bookingtype, '')) = :bookingType", { bookingType: "direct" })
    .andWhere("LEFT(booking.paymentid, 3) = 'pi_'")
    .andWhere("COALESCE(NULLIF(UPPER(booking.currency), ''), 'EUR') = 'EUR'")
    .andWhere("booking.total_price_minor IS NULL");

  if (limit) query = query.limit(limit);

  const bookings = await query.getMany();
  console.info(`Found ${bookings.length} eligible direct bookings to inspect.`);
  if (bookings.length === 0) return;

  const stripeSecret = await fetchStripeSecret();
  if (!stripeSecret) {
    throw new Error("Stripe secret not found. Set STRIPE_SECRET_KEY or ensure SSM access to /stripe/keys/secret/live.");
  }

  const stripe = new Stripe(stripeSecret);
  const counts = { updated: 0, wouldUpdate: 0, skipped: 0, errors: 0 };

  await bookings.reduce((pending, booking) => pending.then(async () => {
    const result = await backfillDirectBookingFromPaymentIntent(booking, stripe, client, commit);
    if (result === "updated") counts.updated++;
    else if (result === "wouldUpdate") counts.wouldUpdate++;
    else if (result === "error") counts.errors++;
    else counts.skipped++;
  }), Promise.resolve());

  console.info(
    `Finished. updated=${counts.updated} wouldUpdate=${counts.wouldUpdate} skipped=${counts.skipped} errors=${counts.errors}`
  );
}

await runBackfill(main);
