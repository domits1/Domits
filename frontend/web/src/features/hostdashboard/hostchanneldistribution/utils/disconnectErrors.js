import { classifyListingError, errorCodeOf } from "./listingErrors";

// What to do when disconnectChannel fails (Enes's contract). The code decides, not the status: 404,
// 409 and 503 each carry several meanings. `refresh` says whether to read the listing again, because
// the channel may have changed or gone. The refreshed card then explains the rest. Entries say
// `reread` like listingErrors.js, whose answers are used as they are.

export const DISCONNECT_ERROR_MESSAGE = "We couldn't turn this off. Try again.";

const DISCONNECT_ERRORS = {
  DISTRIBUTION_CHANNEL_NOT_FOUND: {
    reread: true,
    message: "This connection is no longer there. We refreshed your listing.",
  },
  DISTRIBUTION_NOT_TURNED_ON: {
    reread: true,
    message: "This listing isn't turned on, so there's nothing to turn off.",
  },
  // Nothing changed on the backend, so there is nothing to read again.
  DISTRIBUTION_TRY_AGAIN: { reread: false, message: "Turning off didn't go through and nothing changed. Try again." },
  DISTRIBUTION_NOT_CONFIGURED: {
    reread: false,
    message: "Turning off isn't available right now. Try again later or contact support.",
  },
};

const STATUS_SERVER_ERROR = 500;

// An unknown code, or no code, only tells the host to try again. A server error may have started the
// disconnect before failing, so it is read again; anything else says nothing about the channel.
export function classifyDisconnectError(error) {
  const known = classifyListingError(error) ?? DISCONNECT_ERRORS[errorCodeOf(error)];
  if (known) return { refresh: known.reread, message: known.message };
  return { refresh: error?.status >= STATUS_SERVER_ERROR, message: DISCONNECT_ERROR_MESSAGE };
}
