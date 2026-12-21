import { Property_Location } from "database/models/Property_Location";
import { Property } from "database/models/Property";
import { toValidCoordinates } from "../../functions/PropertyHandler/util/coordinateRange.js";

// Nominatim allows one request per second. The margin covers the time a request takes to start.
export const MIN_REQUEST_INTERVAL_MS = 1100;

const BLOCKING_STATUSES = new Set([429, 403]);

export function parseArgs(argv) {
  const args = { commit: false, limit: null, after: "" };
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === "--commit") {
      args.commit = true;
    } else if (argument === "--limit") {
      const parsed = Number(argv[++index]);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new Error("--limit expects a positive safe integer");
      }
      args.limit = parsed;
    } else if (argument === "--after") {
      const value = argv[++index];
      if (!value || value.startsWith("--")) throw new Error("--after expects a property id");
      args.after = value;
    } else {
      // A mistyped flag such as --apply would otherwise run a dry run while the operator believes it wrote.
      throw new Error(`Unknown argument ${argument}. Known: --commit, --limit <n>, --after <property id>`);
    }
  }
  return args;
}

const isBlank = (value) => String(value ?? "").trim() === "";
const isMissing = (value) => value === null || value === undefined;

export function classifyRow(row) {
  const missingLatitude = isMissing(row.latitude);
  const missingLongitude = isMissing(row.longitude);
  if (!missingLatitude && !missingLongitude) return "complete";
  // One value without the other is corrupt. Filling the other half would overwrite a value, so it is only reported.
  if (missingLatitude !== missingLongitude) return "halfPoint";
  if (isBlank(row.street) && isBlank(row.postalcode) && isBlank(row.city)) return "noAddress";
  return "candidate";
}

export const toGeocodeInput = (row) => ({
  street: row.street,
  houseNumber: row.housenumber,
  postalCode: row.postalcode,
  city: row.city,
  country: row.country,
});

const isNumber = (value) => typeof value === "number";

// The geocoder answers numbers. A string here means it is broken, and toValidCoordinates would coerce it into range.
// The range itself is shared with the API so the script and the API cannot disagree about the globe.
export const isValidPoint = (point) =>
  isNumber(point?.latitude) &&
  isNumber(point?.longitude) &&
  toValidCoordinates(point.latitude, point.longitude) !== null;

export function createThrottle({ minIntervalMs, now = Date.now, sleep }) {
  let lastRequestAt = null;
  return async () => {
    if (lastRequestAt !== null) {
      const remaining = lastRequestAt + minIntervalMs - now();
      if (remaining > 0) await sleep(remaining);
    }
    lastRequestAt = now();
  };
}

// geocodeAddress retries with a coarser query inside one call, so a pause between rows is not enough.
// It also swallows errors and answers null, so a block is recorded here, where the status is visible.
export function createThrottledFetch({ fetchImpl, throttle }) {
  const state = { blockedStatus: null, requestErrors: 0 };
  const throttledFetch = async (...args) => {
    await throttle();
    let response;
    try {
      response = await fetchImpl(...args);
    } catch (error) {
      state.requestErrors++;
      throw error;
    }
    if (BLOCKING_STATUSES.has(response.status)) state.blockedStatus = response.status;
    else if (!response.ok) state.requestErrors++;
    return response;
  };
  return { fetch: throttledFetch, state };
}

// The guard in the where clause is what stops a point that appeared since the select from being overwritten.
export async function fillNullCoordinates(client, propertyId, point) {
  const result = await client
    .createQueryBuilder()
    .update(Property_Location)
    .set({ latitude: point.latitude, longitude: point.longitude })
    .where("property_id = :propertyId", { propertyId })
    .andWhere("latitude IS NULL")
    .andWhere("longitude IS NULL")
    .execute();
  return Number(result?.affected) > 0;
}

export function selectCandidates(client, { limit, after }) {
  let query = client
    .getRepository(Property_Location)
    .createQueryBuilder("pl")
    .where("(pl.latitude IS NULL OR pl.longitude IS NULL)")
    .orderBy("pl.property_id", "ASC");
  // Rows that cannot be found stay null and are selected again. The cursor lets a small batch move past them.
  if (after) query = query.andWhere("pl.property_id > :after", { after });
  if (limit) query = query.limit(limit);
  return query.getMany();
}

export function selectPropertiesWithoutLocation(client) {
  return client
    .getRepository(Property)
    .createQueryBuilder("property")
    .select(["property.id", "property.title", "property.status"])
    .leftJoin("property_location", "pl", "pl.property_id = property.id")
    .where("pl.property_id IS NULL")
    .orderBy("property.id", "ASC")
    .getMany();
}

export async function processRow(row, { geocode, writeCoordinates, commit }) {
  const kind = classifyRow(row);
  if (kind !== "candidate") return { outcome: "skipped", reason: kind };

  const point = await geocode(toGeocodeInput(row));
  if (!isValidPoint(point)) return { outcome: "notFound" };
  if (!commit) return { outcome: "wouldWrite", point };

  const written = await writeCoordinates(row.property_id, point);
  return written ? { outcome: "written", point } : { outcome: "skipped", reason: "changedMeanwhile" };
}

export async function backfillRows(rows, { commit, limit, geocode, writeCoordinates, isBlocked, onRow }) {
  const counts = { checked: 0, geocoded: 0, written: 0, notFound: 0, skipped: 0 };
  let cursor = "";
  let blocked = false;

  for (const row of rows) {
    const result = await processRow(row, { geocode, writeCoordinates, commit });
    // The geocoder answers null when it is blocked, so that answer must not count as "not found".
    if (isBlocked()) {
      blocked = true;
      break;
    }
    counts.checked++;
    if (result.outcome === "written") counts.written++;
    if (result.outcome === "written" || result.outcome === "wouldWrite") counts.geocoded++;
    if (result.outcome === "notFound") counts.notFound++;
    if (result.outcome === "skipped") counts.skipped++;
    cursor = row.property_id;
    onRow(row, result);
  }

  const complete = !blocked && (limit === null || rows.length < limit);
  return { counts, cursor, blocked, complete };
}

export function buildReport({
  counts,
  commit,
  complete,
  blocked,
  blockedStatus,
  cursor,
  requestErrors,
  withoutLocation,
}) {
  const mode = commit ? "commit" : "dry run";
  const totals = [
    `checked=${counts.checked}`,
    `geocoded=${counts.geocoded}`,
    `written=${counts.written}`,
    `notFound=${counts.notFound}`,
    `skipped=${counts.skipped}`,
    `requestErrors=${requestErrors}`,
  ];
  if (withoutLocation) totals.push(`noLocationRow=${withoutLocation.length}`);

  const lines = [`Finished ${mode}. ${totals.join(" ")}`];
  // Nothing was checked when the first row was blocked, so there is no cursor to continue from.
  const continueWith = cursor
    ? `continue with ${commit ? "--commit " : ""}--after ${cursor}`
    : `run the same command again${commit ? " with --commit" : ""}`;

  if (!commit) lines.push("Nothing was written. Run again with --commit to write.");
  if (blocked) {
    lines.push(`Stopped: Nominatim answered ${blockedStatus}. Wait before trying again, then ${continueWith}`);
  } else if (!complete) {
    lines.push(`Not complete. ${continueWith.charAt(0).toUpperCase()}${continueWith.slice(1)}`);
  }
  if (counts.notFound > 0) {
    lines.push("Rows that were not found stay null. They are selected again by a run without --after.");
  }
  for (const property of withoutLocation ?? []) {
    lines.push(`no location row: ${property.id} "${property.title}" (${property.status})`);
  }
  return lines;
}
