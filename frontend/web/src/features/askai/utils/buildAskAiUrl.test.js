import { ASK_AI_PROVIDERS, ASK_AI_STRATEGY_CLIPBOARD, ASK_AI_STRATEGY_URL } from "../constants/askAiProviders";
import { buildAskAiUrl } from "./buildAskAiUrl";

const TRICKY_PROMPT = "Line one\nLine two & more? yes #1 100% (https://domits.com/) é";

const providersWith = (strategy) =>
  ASK_AI_PROVIDERS.filter((provider) => provider.strategy === strategy).map((provider) => [provider.name, provider]);

describe("buildAskAiUrl", () => {
  test.each(providersWith(ASK_AI_STRATEGY_URL))(
    "%s gets the encoded prompt appended to its base URL",
    (_name, provider) => {
      expect(buildAskAiUrl(provider, TRICKY_PROMPT)).toBe(provider.baseUrl + encodeURIComponent(TRICKY_PROMPT));
    }
  );

  test.each(providersWith(ASK_AI_STRATEGY_CLIPBOARD))(
    "%s gets its base URL only, without the prompt",
    (_name, provider) => {
      expect(buildAskAiUrl(provider, TRICKY_PROMPT)).toBe(provider.baseUrl);
    }
  );

  test("the query decodes back to the exact prompt, so nothing is double-encoded or lost", () => {
    const claude = ASK_AI_PROVIDERS.find((provider) => provider.id === "claude");
    const url = buildAskAiUrl(claude, TRICKY_PROMPT);
    expect(new URL(url).searchParams.get("q")).toBe(TRICKY_PROMPT);
  });
});
