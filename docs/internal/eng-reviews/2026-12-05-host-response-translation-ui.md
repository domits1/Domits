# Host response translation with editable previews and explicit approval

Pull request: not supplied
Issue: not supplied
Reviewed commit: fef9d0d06
Target: current branch feat/host-response-translation-ui; frontend slice 5ad8da999..fef9d0d06.
Result: no verified P1/P2 correctness blockers; two P3 findings await decisions.
Method: architecture, code quality, tests, performance; independent second reviewer agreed.

## Architecture

Component-level view:

```text
Authorized respondable review
  ▼ existing review-keyed HostResponseForm
  ▼ ResponseTranslation ▶ authenticated reviewAPI ▶ existing translation endpoint
  ▼ editable preview ▶ explicit Use Translation ▶ existing response editor
  ▼ explicit Save draft OR Publish response ▶ existing persistence flow
```

### What already exists

- ReceivedReviews.js:80-84 mounts the editor only for a respondable review; :299 keys selection by user/review.
- HostResponseForm.js:18 keys ResponseEditor by review ID; existing draft/publish actions remain authoritative.
- HostReviews.js:43 loads server-authorized respondable reviews; identity changes clear eligibility.
- LanguageContext, settings languageOptions and HostResponse CSS are reused; no global locale mutation.
- Backend translation is a no-store suggestion endpoint with authorization and no response writes.

### Base decision

Context: this branch stacks frontend on backend translation, guardrail and AI prerequisites.
Options: target backend prerequisite, or include the entire stack against acceptance.
Choice for frontend scope: compare against feat/host-response-translation (5ad8da999).
Consequence: 158 insertions + 1 deletion = 159 changed lines before this report.
Against local origin/acceptance, the branch contains 1,661 insertions + 56 deletions across 37 files;
that comparison exceeds the user's 300-line frontend PR limit. Remote PR base has not been verified or changed.
Prerequisite backend reviews already exist in this directory; this review does not certify their live deployment.

## Findings and decisions

### [P3] (confidence: 9/10) Restore focus after discarding a translation

Evidence: frontend/web/src/features/review/views/ResponseTranslation.js:63:
`<button type="button" disabled={disabled} onClick={reset}>` (Discard).
At :23, reset calls `setPreview(null)`; at :56, `{preview && <>` owns this button.
Removing the focused Discard button leaves keyboard users without a deliberate focus destination.
Existing AI discard in HostResponseForm.js:139 calls `editor.current?.focus()`.
Decision: pending. Recommend focus the existing editor after discard; alternatively focus Translate Response.
No code fix applied during this review.

### [P3] (confidence: 10/10) Add timeout and authentication-reset regressions

Evidence: ResponseTranslation.js:25: `const authReset = () => { reset(); setOriginal(null); };`
ResponseTranslation.js:34 schedules cancellation and `setError(true)` after 15,000 ms.
ResponseTranslation.test.js:11-42 covers editable visibility, preview/restore, draft/publish,
review switching, retry, AI content, and source changes; neither timeout nor authChanged is exercised.
Decision: pending. Recommend fake-timer timeout and authChanged late-result tests.
Handling exists in production code; this is a coverage gap, not an observed production failure.

## Failure modes

| Path/failure | Test coverage | Handling and user experience |
|---|---|---|
| Invalid/empty editor text | Yes | Translate disabled; manual editor available. |
| Unsupported/malformed provider output | API tests cover empty/markup | API rejects result; visible generic error and retry. |
| Network/server failure | Yes | Original unchanged; visible error and retry. |
| Duplicate clicks | Yes | Ref guard and disabled button prevent duplicate translation requests. |
| Review switch/unmount or source edit | Yes | Request aborted and identity checked; stale preview ignored. |
| 15-second timeout | Missing focused test | Abort, clear loading, visible error and retry. |
| Authentication change | Missing translation-specific test | Abort and clear preview/original; existing parent removes eligibility. |
| Empty/invalid edited suggestion | Missing focused test | Acceptance disabled by text/control validation; original remains. |
| Discard focused preview | Missing focused test | Text preserved; focus destination missing (finding above). |
| Accept/draft/publish | Yes | Only explicit actions apply, save, or publish; failures retain editor text. |

No new path was found with all three of missing test, missing handling, and no visible symptom.

## Code quality and performance

Request identity checks plus AbortController reject late completions; timers are cleaned up on cancellation.
One request per translation component, 500-character payloads, bounded local state, no persistence/cache added.
Repeated language allowlists and text checks are small but must track the backend contract.
Independent second opinion found the same two P3 issues; no disagreement on correctness blockers.

## Validation

Focused Jest rerun: 5 suites / 71 tests passed (translation, API, AI, response form, eligibility).
Existing ReceivedReviews async test emitted a React act(...) warning; no test failed.
`git diff --check 5ad8da999..HEAD` passed.
No browser responsiveness, screenshot parity, live provider quality, or deployment validation performed.

## Not in scope

- Backend/guardrail implementation: prerequisite PRs with separate existing review records.
- Dutch/German translation: backend currently supports en/es only; broader support needs backend review.
- Shared AI/translation state-machine refactor: bounded independent suggestions do not justify broad changes.
- Automatic saving/publishing: explicit Host approval remains mandatory.
- Remote PR base edits, commits, pushes or deployment: not requested in this review.
