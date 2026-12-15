import { ASK_AI_PROVIDERS, ASK_AI_STRATEGY_CLIPBOARD, ASK_AI_STRATEGY_URL } from "./askAiProviders";

describe("ASK_AI_PROVIDERS", () => {
  test("lists the six providers in footer order", () => {
    expect(ASK_AI_PROVIDERS.map((provider) => provider.name)).toEqual([
      "ChatGPT",
      "Claude",
      "Gemini",
      "Perplexity",
      "Grok",
      "DeepSeek",
    ]);
  });

  test("ids are unique", () => {
    const ids = ASK_AI_PROVIDERS.map((provider) => provider.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("every provider has a known strategy and an https base URL", () => {
    ASK_AI_PROVIDERS.forEach((provider) => {
      expect([ASK_AI_STRATEGY_URL, ASK_AI_STRATEGY_CLIPBOARD]).toContain(provider.strategy);
      expect(provider.baseUrl.startsWith("https://")).toBe(true);
    });
  });

  test("url providers end in a query prefix and clipboard providers do not", () => {
    ASK_AI_PROVIDERS.forEach((provider) => {
      expect(provider.baseUrl.endsWith("?q=")).toBe(provider.strategy === ASK_AI_STRATEGY_URL);
    });
  });

  test("only Gemini and DeepSeek use the clipboard strategy", () => {
    const clipboardIds = ASK_AI_PROVIDERS.filter((provider) => provider.strategy === ASK_AI_STRATEGY_CLIPBOARD).map(
      (provider) => provider.id
    );
    expect(clipboardIds).toEqual(["gemini", "deepseek"]);
  });
});
