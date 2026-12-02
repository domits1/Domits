import { DOMITS_PROMPT } from "./domitsPrompt";

describe("DOMITS_PROMPT", () => {
  test("starts with the opening sentence of the issue prompt", () => {
    expect(DOMITS_PROMPT.startsWith("I am evaluating hospitality technology")).toBe(true);
  });

  test("ends with the closing sentence of the issue prompt, so the text is complete", () => {
    expect(DOMITS_PROMPT.endsWith("as its hospitality technology and distribution partner.")).toBe(true);
  });

  test("keeps its line breaks and both Domits sites", () => {
    expect(DOMITS_PROMPT.split("\n").length).toBeGreaterThan(30);
    expect(DOMITS_PROMPT).toContain("https://domits.com/");
    expect(DOMITS_PROMPT).toContain("https://bookdomits.com/");
  });
});
