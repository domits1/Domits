import { SiteMinderSoapError } from "../data/siteMinderSoapClient.js";
import { SiteMinderMappingError } from "./siteMinderMappingService.js";

const LOGIN_TYPES = new Set(["SoapFault", 4, 5, 6]);
const SERVER_TYPES = new Set([12, 13]);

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
