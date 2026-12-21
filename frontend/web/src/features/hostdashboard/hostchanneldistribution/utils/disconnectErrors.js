import { classifyListingError, errorAnswerOf, errorCodeOf } from "./listingErrors";
import { ENGLISH_TEXTS } from "./distributionTexts";

// What to do when disconnectChannel fails (Enes's contract). The code decides, not the status: 404,
// 409 and 503 each carry several meanings. `refresh` says whether to read the listing again, because
// the channel may have changed or gone. The refreshed card then explains the rest. Entries say
// `reread` like listingErrors.js, whose answers are used as they are. The messages come from the
// language file (#4312).

export const DISCONNECT_ERROR_MESSAGE = ENGLISH_TEXTS.errors.disconnect;

const DISCONNECT_ERRORS = {
  DISTRIBUTION_CHANNEL_NOT_FOUND: { reread: true, text: "disconnectNotFound" },
  DISTRIBUTION_NOT_TURNED_ON: { reread: true, text: "disconnectNotTurnedOn" },
  // Nothing changed on the backend, so there is nothing to read again.
  DISTRIBUTION_TRY_AGAIN: { reread: false, text: "disconnectTryAgain" },
  DISTRIBUTION_NOT_CONFIGURED: { reread: false, text: "disconnectNotConfigured" },
};

const STATUS_SERVER_ERROR = 500;

// An unknown code, or no code, only tells the host to try again. A server error may have started the
// disconnect before failing, so it is read again; anything else says nothing about the channel.
export function classifyDisconnectError(error, texts = ENGLISH_TEXTS) {
  const code = errorCodeOf(error) ?? "";
  const known =
    classifyListingError(error, texts) ??
    (Object.hasOwn(DISCONNECT_ERRORS, code) ? errorAnswerOf(DISCONNECT_ERRORS[code], texts) : null);
  if (known) return { refresh: known.reread, message: known.message };
  return { refresh: error?.status >= STATUS_SERVER_ERROR, message: texts.errors.disconnect };
}
