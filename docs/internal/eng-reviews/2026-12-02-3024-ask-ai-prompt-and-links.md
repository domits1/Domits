# feat(footer): ask-ai provider config, prompt and URL builders (#3024)

Pull request: #TBD
Issue: #3024
Reviewed commit: f0d97250f
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (7/10) | features/askai/utils/buildDomitsPrompt.js:4 | `PROMPT_LANGUAGE_NAMES[language]` also matches inherited keys. `language = "constructor"` would add "Write your answer in function Object() { [native code] }." The language comes from `localStorage` without validation (`LanguageContext.js`). | Accepted for PR 1, because only a hand-edited `localStorage` value reaches it and `Footer.js` already throws on such a value. Follow-up in PR 2: own-property check or `Map`, plus a test. |
| P4 (6/10) | features/askai/constants/domitsPrompt.test.js:7 | Completeness is only checked at the start and end of the prompt. Deleting a middle section still passes. | Accepted for PR 1. Follow-up: assert the 12 area headings. |

## Decisions and why (no comments in code, so the reasons live here)

- **Prompt stays in English.** Only the buttons and heading are translated. For nl, de and es the prompt gets a blank line and "Write your answer in Dutch/German/Spanish." as its last line. English and unknown codes add nothing. The blank line keeps the instruction visibly separate from the final research requirement.
- **Query prefix lives in `baseUrl`.** ChatGPT, Claude, Perplexity and Grok carry `?q=` in `baseUrl`, so `buildAskAiUrl` is exactly `baseUrl + encodeURIComponent(prompt)`. Gemini and DeepSeek have no prefill and carry the bare URL. A test ties the `?q=` suffix to the strategy so a new provider cannot get it wrong silently.
- **Unknown strategy returns the base URL only.** That is the safe direction: no prompt text leaks into a link that cannot use it.
- **Prompt size.** The prompt is 4,539 characters, 5,851 after encoding. Some servers cut long links, so PR 2 also copies the full prompt to the clipboard for all six providers.
- **Line endings.** A CRLF working copy does not change the prompt: JavaScript normalises line endings inside template literals.
- **Frozen config.** Providers and language names are frozen so no caller can mutate the shared list.

## Mutation check

Each defect was injected on its own, the feature tests were run, and the change was reverted.

| Injected defect | Failing tests |
|---|---|
| `encodeURIComponent` removed | 5 (four url providers, round trip) |
| strategy branch inverted | url and clipboard provider tests |
| single newline before the language line | 3 (nl, de, es) |
| nl mapped to "German" | nl test |
| closing full stop removed from the prompt | completeness test |
| Claude `?q=` prefix removed | provider shape test, round trip |

After the revert all 21 feature tests pass. The full web suite passes except the known baseline `panoramaElitePagesPin.test.jsx` (4 snapshots).

## Not in scope

- UI, clipboard copy, toast and click handling: PR 2.
- Click tracking: open question for the team. The repo has no Google Analytics, only the backend event endpoint for host websites.
- AI logos: none exist in the repo. Open question.
- A shorter prompt: open question for the team.
