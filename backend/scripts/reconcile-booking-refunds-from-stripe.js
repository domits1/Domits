#!/usr/bin/env node

import { fetchStripeSecret, parseBackfillArgs, processBackfillRows, runBackfill } from "./lib/backfillCli.js";
import { reconcileBookingRefund } from "./lib/bookingMoneyBackfill.js";
import Database from "database";
import Stripe from "stripe";
import { Booking } from "database/models/Booking";

async function main() {
  const { commit, limit } = parseBackfillArgs();
  const client = await Database.getInstance();
  let query = client.getRepository(Booking).createQueryBuilder("booking")
    .where("booking.stripe_refund_id IS NOT NULL")
    .andWhere("LEFT(booking.stripe_refund_id, 3) = 're_'");

  if (limit) query = query.limit(limit);

  const bookings = await query.getMany();
  console.info(`Refund reconciliation dry-run=${!commit} limit=${limit ?? "none"}; found=${bookings.length}`);
  if (bookings.length === 0) return;

  const stripeSecret = await fetchStripeSecret();
  if (!stripeSecret) {
    throw new Error("Stripe secret not found. Set STRIPE_SECRET_KEY or ensure SSM access to /stripe/keys/secret/live.");
  }
  const stripe = new Stripe(stripeSecret);
  const counts = { reconciled: 0, wouldReconcile: 0, skipped: 0, errors: 0 };

  await processBackfillRows(
    bookings,
    (booking) => reconcileBookingRefund(booking, stripe, client, commit),
    counts,
    { successResult: "verified", successCount: "reconciled", previewResult: "wouldReconcile" }
  );

  console.info(
    `Finished. reconciled=${counts.reconciled} wouldReconcile=${counts.wouldReconcile} skipped=${counts.skipped} errors=${counts.errors}`
  );
}

await runBackfill(main);
