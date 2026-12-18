import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";

// The host texts of the Distribution tab and its guides, in the language chosen in the navigation (#4312).
// An unknown or missing language falls back to English, so a component rendered without the language provider
// (every test) reads English.
const TEXTS_BY_LANGUAGE = { en, nl, de, es };
const DEFAULT_LANGUAGE = "en";

export const ENGLISH_TEXTS = en.hostDistribution;

export const resolveDistributionTexts = (language) =>
  TEXTS_BY_LANGUAGE[language]?.hostDistribution ?? TEXTS_BY_LANGUAGE[DEFAULT_LANGUAGE].hostDistribution;

// Fills in "{platform}"-style placeholders. A placeholder without a value stays visible, so a missing value shows up
// in a test instead of as an empty gap.
export const fillIn = (template, values = {}) =>
  template.replace(/\{(\w+)\}/g, (placeholder, name) =>
    Object.hasOwn(values, name) ? String(values[name]) : placeholder
  );
