import en from "../../../../content/en.json";
import { ENGLISH_TEXTS, fillIn, resolveDistributionTexts } from "./distributionTexts";

describe("resolveDistributionTexts", () => {
  test("gives the English texts for English", () => {
    expect(resolveDistributionTexts("en")).toBe(en.hostDistribution);
  });

  test.each([undefined, "", "fr", "constructor"])("falls back to English for %p", (language) => {
    expect(resolveDistributionTexts(language)).toBe(ENGLISH_TEXTS);
  });
});

describe("fillIn", () => {
  test("fills in every placeholder", () => {
    expect(fillIn("Turn off {platform}? {platform} again.", { platform: "Vrbo" })).toBe("Turn off Vrbo? Vrbo again.");
  });

  test("keeps a placeholder without a value visible", () => {
    expect(fillIn("You have {count} bookings", {})).toBe("You have {count} bookings");
  });
});
