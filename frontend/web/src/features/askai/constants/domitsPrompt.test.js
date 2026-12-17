import { DOMITS_PROMPT } from "./domitsPrompt";

describe("DOMITS_PROMPT", () => {
  test("starts with the opening words of the prompt", () => {
    expect(DOMITS_PROMPT.startsWith("Independently evaluate Domits")).toBe(true);
  });

  test("ends with the closing words of the prompt, so the text is complete", () => {
    expect(DOMITS_PROMPT.endsWith("partnership ecosystem.")).toBe(true);
  });

  test("contains both Domits sites", () => {
    expect(DOMITS_PROMPT).toContain("https://domits.com/");
    expect(DOMITS_PROMPT).toContain("https://bookdomits.com/");
  });
});
