export const ASK_AI_STRATEGY_URL = "url";
export const ASK_AI_STRATEGY_CLIPBOARD = "clipboard";

export const ASK_AI_PROVIDERS = Object.freeze([
  Object.freeze({
    id: "chatgpt",
    name: "ChatGPT",
    baseUrl: "https://chatgpt.com/?q=",
    strategy: ASK_AI_STRATEGY_URL,
  }),
  Object.freeze({
    id: "claude",
    name: "Claude",
    baseUrl: "https://claude.ai/new?q=",
    strategy: ASK_AI_STRATEGY_URL,
  }),
  Object.freeze({
    id: "gemini",
    name: "Gemini",
    baseUrl: "https://gemini.google.com/app",
    strategy: ASK_AI_STRATEGY_CLIPBOARD,
  }),
  Object.freeze({
    id: "perplexity",
    name: "Perplexity",
    baseUrl: "https://www.perplexity.ai/search?q=",
    strategy: ASK_AI_STRATEGY_URL,
  }),
  Object.freeze({
    id: "grok",
    name: "Grok",
    baseUrl: "https://grok.com/?q=",
    strategy: ASK_AI_STRATEGY_URL,
  }),
  Object.freeze({
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://chat.deepseek.com/",
    strategy: ASK_AI_STRATEGY_CLIPBOARD,
  }),
]);
