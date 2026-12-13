import { ASK_AI_STRATEGY_URL } from "../constants/askAiProviders";

export const buildAskAiUrl = (provider, prompt) => {
  if (provider.strategy !== ASK_AI_STRATEGY_URL) {
    return provider.baseUrl;
  }
  return provider.baseUrl + encodeURIComponent(prompt);
};
