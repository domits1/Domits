# feat(footer): use the shorter Domits evaluation prompt (#3024)

Pull request: #TBD
Issue: #3024
Reviewed commit: staged diff of "feat(footer): use the shorter Domits evaluation prompt (#3024)"
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | features/askai/constants/domitsPrompt.js:1 | The shorter prompt no longer tells the AI to separate implemented from announced capabilities, to give source links, or not to invent features, partnerships or certifications. Answers can contain more unverified claims. | Accepted. This is the text Stefan chose on 4 December. |
| P4 (5/10) | features/askai/constants/domitsPrompt.test.js:11 | Completeness is checked at the start, the end and the two URLs only. Deleting a middle topic such as "security, compliance" still passes. | Accepted. A full-text equality test would only copy the constant, and Stefan's wording may still change. |

## Decisions and why (no comments in code, so the reasons live here)

- **Shorter prompt.** Stefan chose the shorter prompt on 4 December. `DOMITS_PROMPT` is now one paragraph that starts with "Independently evaluate Domits" and ends with "partnership ecosystem.". It still contains both sites, https://domits.com/ and https://bookdomits.com/.
- **Size.** The prompt is 553 characters, 715 after URL encoding (measured with `encodeURIComponent`). The previous prompt was 4,539 and 5,851. The link is now short enough that servers cutting long links are no longer a concern for the link-out.
- **Tests removed.** The 12 area headings, "Research requirements:", the start sentence, the end sentence and the line-count test only fit the old text. They are replaced by three tests: start, end, and both site URLs.
- **Tests kept.** The language-line tests (blank line, then "Write your answer in Dutch/German/Spanish.") and the inherited-key test (`constructor`, `toString`, `__proto__`, `hasOwnProperty`) are unchanged. They compare against `DOMITS_PROMPT`, so they follow the new text.
- **The earlier eng-review is not rewritten.** `2026-12-02-3024-ask-ai-prompt-and-links.md` describes PR #4112 and the long prompt. Its size notes and heading findings apply to that PR only.

## Mutation check

Each defect was injected on its own, the askai tests were run, and the change was reverted.

| Injected defect | Failing tests |
|---|---|
| closing full stop removed from the prompt | end test |
| opening changed to "Evaluate" | start test |
| https://bookdomits.com/ removed | site URL test |
| https://domits.com/ changed to https://domits.nl/ | site URL test |

After the revert all 25 askai tests pass. The full web suite passes except the known baseline `panoramaElitePagesPin.test.jsx` (4 snapshots). `websiteEditorPageSiteProperties` timed out under full-suite load and passes alone (16 tests).

## Not in scope

- Buttons and the official AI logos: the next PR.
- Click tracking: later, through Google Tag Manager. The GTM container GTM-NKNTZVVX is in `frontend/web/public/index.html`.
