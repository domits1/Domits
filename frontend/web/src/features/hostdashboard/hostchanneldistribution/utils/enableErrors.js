import { classifyListingError, errorAnswerOf, errorCodeOf } from "./listingErrors";
import { ENGLISH_TEXTS } from "./distributionTexts";

// What to do when enableDistribution fails (Enes's contract). The code decides, not the status: 409
// and 422 and 503 each carry several meanings. `reread` says whether to read the listings again,
// because the listing may have changed, and the refreshed listing then explains itself ("Setting up
// your listing…" for a setup that did not finish, what is missing for a listing that is not ready).
// No text (message "") where the refreshed listing says enough. validationDetails of a refused setup
// are for engineers and never shown. The messages come from the language file (#4312).

export const ENABLE_ERROR_MESSAGE = ENGLISH_TEXTS.errors.enable;
export const TIMEZONE_REQUIRED_MESSAGE = ENGLISH_TEXTS.errors.timezoneRequired;

const ENABLE_ERRORS = {
  DISTRIBUTION_LISTING_NOT_READY: { reread: true, text: null },
  DISTRIBUTION_TIMEZONE_CHOICE_NEEDED: { reread: true, text: "timezoneRequired" },
  DISTRIBUTION_TIMEZONE_INVALID_CHOICE: { reread: true, text: "timezoneInvalid" },
  DISTRIBUTION_TIMEZONE_UNKNOWN_COUNTRY: { reread: false, text: "timezoneUnknownCountry" },
  DISTRIBUTION_ALREADY_IN_PROGRESS: { reread: true, text: null },
  DISTRIBUTION_TRY_AGAIN: { reread: true, text: "enableTryAgain" },
  DISTRIBUTION_CHANNEX_REFUSED: { reread: true, text: "enableRefused" },
  DISTRIBUTION_NEEDS_ATTENTION: { reread: true, text: "enableNeedsAttention" },
  // Nothing about the listing changed, so there is nothing to read again.
  DISTRIBUTION_OWN_CHANNEX_ACCOUNT: { reread: false, text: "enableOwnAccount" },
  DISTRIBUTION_NOT_CONFIGURED: { reread: false, text: "notConfigured" },
};

const STATUS_SERVER_ERROR = 500;

// An unknown code, or no code, only tells the host to try again. A server error may have left the
// listing half set up, so it is read again; anything else says nothing about the listing.
export function classifyEnableError(error, texts = ENGLISH_TEXTS) {
  const listingAnswer = classifyListingError(error, texts);
  if (listingAnswer) return listingAnswer;
  const code = errorCodeOf(error) ?? "";
  if (Object.hasOwn(ENABLE_ERRORS, code)) return errorAnswerOf(ENABLE_ERRORS[code], texts);
  return { reread: error?.status >= STATUS_SERVER_ERROR, message: texts.errors.enable };
}
