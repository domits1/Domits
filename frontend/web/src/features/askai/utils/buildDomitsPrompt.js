import { DOMITS_PROMPT, PROMPT_LANGUAGE_NAMES } from "../constants/domitsPrompt";

export const buildDomitsPrompt = (language) => {
  const languageName = PROMPT_LANGUAGE_NAMES.get(language);
  if (!languageName) {
    return DOMITS_PROMPT;
  }
  return `${DOMITS_PROMPT}\n\nWrite your answer in ${languageName}.`;
};
