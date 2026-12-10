import { gunzipSync, gzipSync } from "node:zlib";

export const MAX_SITE_PROPERTY_SNAPSHOTS_JSON_BYTES = 4 * 1024 * 1024;

export const encodeSitePropertySnapshots = (snapshots) =>
  JSON.stringify({ gzip: gzipSync(JSON.stringify(snapshots)).toString("base64") });

export const readStoredSitePropertySnapshots = (stored) => {
  if (typeof stored?.gzip !== "string") {
    return stored;
  }
  const json = gunzipSync(Buffer.from(stored.gzip, "base64"), {
    maxOutputLength: MAX_SITE_PROPERTY_SNAPSHOTS_JSON_BYTES,
  });
  return JSON.parse(json.toString("utf8"));
};
