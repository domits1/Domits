import { classifyListingError, errorAnswerOf, errorCodeOf } from "./listingErrors";
import { ENGLISH_TEXTS } from "./distributionTexts";

export const CONNECT_ERROR_MESSAGE = ENGLISH_TEXTS.errors.connect;

const CONNECT_SESSION_ERRORS = {
  DISTRIBUTION_NOT_TURNED_ON: { reread: true, text: "connectNotTurnedOn" },
};

// What to do when the connect session cannot be created: the sentence for the host and whether to
// read the listings again. DISTRIBUTION_CONNECT_SESSION_FAILED and anything unknown, including a
// request that got no answer, only tell the host to try again.
export function classifyConnectSessionError(error, texts = ENGLISH_TEXTS) {
  const listingAnswer = classifyListingError(error, texts);
  if (listingAnswer) return listingAnswer;
  const code = errorCodeOf(error) ?? "";
  if (Object.hasOwn(CONNECT_SESSION_ERRORS, code)) return errorAnswerOf(CONNECT_SESSION_ERRORS[code], texts);
  return { reread: false, message: texts.errors.connect };
}
