import { ENGLISH_TEXTS } from "./distributionTexts";

export const UNTITLED_LISTING = ENGLISH_TEXTS.page.untitledListing;

const HAS_LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

export function describeListingTitle(listing, texts = ENGLISH_TEXTS) {
  const title = typeof listing?.title === "string" ? listing.title.trim() : "";
  return HAS_LETTER_OR_DIGIT.test(title) ? title : texts.page.untitledListing;
}
