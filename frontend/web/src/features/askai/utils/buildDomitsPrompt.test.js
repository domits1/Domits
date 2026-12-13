import { DOMITS_PROMPT } from "../constants/domitsPrompt";
import { buildDomitsPrompt } from "./buildDomitsPrompt";

describe("buildDomitsPrompt", () => {
  test("returns the standard prompt unchanged for en", () => {
    expect(buildDomitsPrompt("en")).toBe(DOMITS_PROMPT);
  });

  test("falls back to the unchanged prompt for an unknown or missing language", () => {
    expect(buildDomitsPrompt("fr")).toBe(DOMITS_PROMPT);
    expect(buildDomitsPrompt(undefined)).toBe(DOMITS_PROMPT);
  });

  test.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "ignores the inherited key %s and returns the unchanged prompt",
    (language) => {
      expect(buildDomitsPrompt(language)).toBe(DOMITS_PROMPT);
    }
  );

  test.each([
    ["nl", "Dutch"],
    ["de", "German"],
    ["es", "Spanish"],
  ])("%s appends one language line after a blank line", (language, languageName) => {
    expect(buildDomitsPrompt(language)).toBe(`${DOMITS_PROMPT}\n\nWrite your answer in ${languageName}.`);
  });

  test("adds the language line only once, at the end", () => {
    const prompt = buildDomitsPrompt("nl");
    expect(prompt.startsWith(DOMITS_PROMPT)).toBe(true);
    expect(prompt.match(/Write your answer in/g)).toHaveLength(1);
  });
});
