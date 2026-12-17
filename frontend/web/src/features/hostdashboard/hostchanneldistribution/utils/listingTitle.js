export const UNTITLED_LISTING = "Untitled listing";

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function describeListingTitle(listing) {
  const title = typeof listing?.title === "string" ? listing.title.trim() : "";
  return HAS_LETTER_OR_DIGIT.test(title) ? title : UNTITLED_LISTING;
}
