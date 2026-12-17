#!/usr/bin/env node

// One-off, by hand. Nothing calls this script: no Lambda, no migration, no npm script.
// Dry run unless --commit is given. See docs/internal/eng-reviews/2026-12-14-778-coordinates-backfill.md.

import Database from "database";
import { geocodeAddress } from "../functions/PropertyHandler/util/geocoding.js";
import {
  MIN_REQUEST_INTERVAL_MS,
  backfillRows,
  buildReport,
  createThrottle,
  createThrottledFetch,
  fillNullCoordinates,
  parseArgs,
  selectCandidates,
  selectPropertiesWithoutLocation,
} from "./lib/propertyCoordinatesBackfill.js";

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

// The street and house number stay out of the output. The point is exact, so keep the output off shared channels.
const logRow = (row, result) => {
  const detail = result.point ? `${result.point.latitude},${result.point.longitude}` : result.reason || "";
  console.log(`${result.outcome} ${row.property_id} ${row.city}, ${row.country} ${detail}`.trimEnd());
};

let client = null;

const main = async () => {
  // Parsed before the database is opened, so a mistyped flag fails without touching anything.
  const { commit, limit, after } = parseArgs(process.argv.slice(2));
  client = await Database.getInstance();
  const mode = commit ? "commit" : "dry run";
  console.log(
    `Backfill property coordinates - ${mode} schema=${client.options.schema} limit=${limit ?? "none"} after=${after || "(start)"}`
  );

  const rows = await selectCandidates(client, { limit, after });
  // A later batch would print the same list again, so only the first batch lists them.
  const withoutLocation = after ? null : await selectPropertiesWithoutLocation(client);
  console.log(`Found ${rows.length} rows with a missing latitude or longitude.`);

  const originalFetch = globalThis.fetch;
  const throttled = createThrottledFetch({
    fetchImpl: originalFetch,
    throttle: createThrottle({ minIntervalMs: MIN_REQUEST_INTERVAL_MS, sleep }),
  });
  // geocodeAddress calls the global fetch, and may call it twice for one row.
  globalThis.fetch = throttled.fetch;

  let summary;
  try {
    summary = await backfillRows(rows, {
      commit,
      limit,
      geocode: geocodeAddress,
      // A long run outlives the 15 minute database token, and only getInstance renews it.
      writeCoordinates: async (propertyId, point) => {
        client = await Database.getInstance();
        return fillNullCoordinates(client, propertyId, point);
      },
      isBlocked: () => throttled.state.blockedStatus !== null,
      onRow: logRow,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  const report = buildReport({
    ...summary,
    commit,
    blockedStatus: throttled.state.blockedStatus,
    requestErrors: throttled.state.requestErrors,
    withoutLocation,
  });
  for (const line of report) console.log(line);
  if (summary.blocked) process.exitCode = 1;
};

try {
  await main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
} finally {
  if (client?.isInitialized) await client.destroy();
}
