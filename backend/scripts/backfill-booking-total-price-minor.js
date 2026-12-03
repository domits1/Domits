#!/usr/bin/env node

import { parseBackfillArgs, runBackfill } from "./lib/backfillCli.js";
import { backfillStoredBookingAmount } from "./lib/bookingMoneyBackfill.js";
import Database from "database";
import { Booking } from "database/models/Booking";

async function main() {
  const { commit, limit } = parseBackfillArgs();
  const client = await Database.getInstance();
  let query = client.getRepository(Booking).createQueryBuilder("booking")
    .where("booking.total_price_minor IS NULL").andWhere("booking.total_price IS NOT NULL");

  if (limit) query = query.limit(limit);

  const bookings = await query.getMany();
  const counts = { updated: 0, wouldUpdate: 0, skipped: 0, errors: 0 };

  console.info(`Backfill stored booking amounts to integer minor units - commit=${commit} limit=${limit ?? "none"}`);
  console.info(`Found ${bookings.length} rows with a legacy total price and no exact amount.`);

  await bookings.reduce((pending, booking) => pending.then(async () => {
    const result = await backfillStoredBookingAmount(booking, client, commit);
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
