import { SiteMinderSoapError } from "../data/siteMinderSoapClient.js";
import { SiteMinderMappingError } from "./siteMinderMappingService.js";

// OTA error types: 4 authentication, 5 authentication timeout, 6 authorization.
const LOGIN_TYPES = new Set(["SoapFault", 4, 5, 6]);
// OTA error types: 12 processing exception, 13 application error.
const SERVER_TYPES = new Set([12, 13]);

// What a failed send means for its rows. Only a refusal of this message is final. Everything else can
// work later, and giving up on it would leave a booked night on sale at SiteMinder.
export const describeAvailabilityFailure = (error) => {
  if (error instanceof SiteMinderMappingError) {
    return { isFinal: true, reason: error.code };
  }
  if (!(error instanceof SiteMinderSoapError)) {
    return { isFinal: false, reason: "UNEXPECTED_ERROR", needsAttention: true, affectsEveryVilla: false };
  }

  const types = error.errors.map(({ type }) => type);
  if (types.some((type) => LOGIN_TYPES.has(type))) {
    return { isFinal: false, reason: "SITEMINDER_LOGIN", needsAttention: true, affectsEveryVilla: true };
  }
  const isRefusal = types.some((type) => Number.isInteger(type) && !SERVER_TYPES.has(type));
  if (isRefusal && !error.retryable) {
    return { isFinal: true, reason: "SITEMINDER_REFUSED" };
  }
  return { isFinal: false, reason: "SITEMINDER_UNAVAILABLE", needsAttention: false, affectsEveryVilla: true };
};
