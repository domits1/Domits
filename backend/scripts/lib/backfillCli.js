import { Booking } from "database/models/Booking";
import { SystemManagerRepository } from "../../ORM/data/systemManagerRepository.js";
import Stripe from "stripe";

export function parseBackfillArgs() {
  const args = process.argv.slice(2);
  const commit = args.includes("--commit");
  const limitIndex = args.indexOf("--limit");
  let limit = null;

  if (limitIndex !== -1) {
    const parsed = Number(args[limitIndex + 1]);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new Error("--limit expects a positive safe integer");
    }
    limit = parsed;
  }

  return { commit, limit };
}

export async function fetchStripeSecret() {
  const envSecret = process.env.STRIPE_SECRET_KEY?.trim();
  if (envSecret) return envSecret;

  try {
    const repository = new SystemManagerRepository();
    return await repository.getSystemManagerParameter("/stripe/keys/secret/live");
  } catch (error) {
    console.error("Failed to fetch Stripe secret from SSM:", error.message || error);
    return null;
  }
}

export async function createStripeClient() {
  const stripeSecret = await fetchStripeSecret();
  if (!stripeSecret) {
    throw new Error("Stripe secret not found. Set STRIPE_SECRET_KEY or ensure SSM access to /stripe/keys/secret/live.");
  }
  return new Stripe(stripeSecret);
}

export async function updateBookingMinorUnits(client, booking, changes, paymentId = null) {
  try {
    let query = client.createQueryBuilder().update(Booking).set(changes)
      .where("id = :id", { id: booking.id }).andWhere("total_price_minor IS NULL");
    if (paymentId) query = query.andWhere("paymentid = :paymentId", { paymentId });
    const result = await query.execute();
    return Number(result?.affected) > 0 ? "updated" : "skipped";
  } catch (error) {
    console.error(`Failed to update booking ${booking.id}:`, error.message || error);
    return "error";
  }
}

export async function runBackfill(main) {
  try {
    await main();
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  }
}

export async function processBackfillRows(rows, processRow, counts, {
  successResult,
  successCount = successResult,
  previewResult,
}) {
  for (const row of rows) {
    const result = await processRow(row);
    if (result === successResult) counts[successCount]++;
    else if (previewResult && result === previewResult) counts[previewResult]++;
    else if (result === "error") counts.errors++;
    else counts.skipped++;
  }
}
