import { ENGLISH_TEXTS } from "./distributionTexts";

// The two answers every host listing route can give about the listing itself (Enes's contract).
// Routes decide by errorCode, never by status alone: a status says little about the listing.
//
// `reread` says whether the caller should read the listings again, because the listing may have
// changed or gone on the other side. The messages come from the language file (#4312).
const LISTING_ERRORS = {
  DISTRIBUTION_LISTING_NOT_FOUND: { reread: true, text: "listingNotFound" },
  DISTRIBUTION_LISTING_NOT_OWNED: { reread: false, text: "listingNotOwned" },
};

export const errorCodeOf = (error) => error?.responseBody?.errorCode;

// Turns { reread, text } from a table like the one above into { reread, message } in the host's language.
export const errorAnswerOf = (entry, texts) => ({ reread: entry.reread, message: entry.text ? texts.errors[entry.text] : "" });

export const classifyListingError = (error, texts = ENGLISH_TEXTS) => {
  const code = errorCodeOf(error);
  return Object.hasOwn(LISTING_ERRORS, code ?? "") ? errorAnswerOf(LISTING_ERRORS[code], texts) : null;
};
