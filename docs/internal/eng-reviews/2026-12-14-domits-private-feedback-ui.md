# Private Feedback to Domits in the guest review form

Pull request: not supplied; link this record in the PR checklist.
Issue: not supplied.
Reviewed commit: f8e026ca1b7fb77607ba8274877f9fe81d89c2da
Comparison: origin/acceptance...HEAD; acceptance e469c8950fab859edd9f32bf3613dd1d8abf8a89.
Review date: 2026-12-14.
Result: no blocking findings. Architecture, code quality, tests and performance passes complete.

## Findings

No findings. No implementation changes were required by this review.

## Architecture

This diff adds one optional field to the existing guest review form and authenticated create request. It reuses review creation and publication rather than adding a second write path. Host feedback and Domits feedback retain separate payload keys. The backend implementation is already in acceptance.

Component-level data flow:

```text
Guest review form
  â–¼ validate and normalize optional Domits text
createReview + existing identity token
  â–¼ POST /reviews: domits_private_feedback
Existing backend validation + booking ownership check
  â–¼ existing review creation transaction
Review.domits_private_feedback (excluded from ordinary selects)
  â–² dedicated read, authorized guest or verified configured staff
```

Evidence at the reviewed commit:

- `frontend/web/src/features/review/views/ReviewPage.js:59`: `const feedback = normalizeReviewText(form.domitsPrivateFeedback);` Lines 60â€“64 reject controls and normalized lengths above 500 and identify the field to focus.
- `frontend/web/src/features/review/services/reviewAPI.js:334`: `...(domitsPrivateFeedback ? { domits_private_feedback: domitsPrivateFeedback } : {}),` The adjacent Host field remains `private_feedback`.
- `backend/ORM/models/Review.js:24`: `domits_private_feedback: { type: "text", nullable: true, select: false },` Ordinary ORM reads exclude the note.
- `backend/functions/ReviewSystem/business/service/reviewService.js:760`: `normalizeDomitsPrivateFeedback(value) {` Lines 761â€“770 independently handle absent values, reject unsupported types/controls, normalize line endings and enforce the limit.

## Code quality

Form initialization, reservation resets, edit initialization, error clearing and disabled state all include the new field. Validation runs before any create call; failure focuses the field and exposes an alert through its accessible description. Blank normalized notes are omitted. API mapping uses a named argument and explicit JSON field, preserving the existing trust boundary. The repeated normalization is bounded by the small field size and does not justify another abstraction.

## What already exists

- Existing review eligibility, verified booking ownership and authenticated request handling.
- Existing create/publish sequence, draft recovery and publication retry without another create.
- Existing generation guards against stale responses after navigation.
- Existing backend plain-text validation, transactional persistence, explicit DTOs and author/staff-only private reads.
- Existing textarea styling and accessible error conventions; no new UI dependency.

## Tests and failure modes

Validation results are recorded below after execution. Tests use rendered components with mocked services and backend controller/repository/ORM tests; they are not a live browser-to-database test.

| Path / production failure | Coverage | Handling and user-visible result |
|---|---|---|
| Optional note is empty or whitespace | New component tests and backend tests | Submission proceeds; UI omits the field and backend stores null. |
| Note has controls or exceeds 500 normalized characters | New component tests and backend tests | No create call; focused field, aria-invalid and visible alert; correction clears the error. |
| Line endings or surrounding whitespace differ | New component test and backend tests | Normalized note is saved separately from Host feedback. |
| Creation fails or times out | New component test covers rejected save; no timeout-specific new test | Existing catch displays an error and preserves the note; the field is disabled while saving. |
| Publication fails after draft creation | Existing publication retry tests | Saved draft ID is retained and a visible retry card avoids another create; the note was included in the draft write. |
| Navigation happens during a write | Existing stale creation/publication/edit tests | Generation guards prevent old results replacing the current form; the new field shares the reset lifecycle. No field-specific stale-response test. |
| Editing an existing review | Existing edit tests | INITIAL_FORM defaults keep the new state defined; the field is hidden and the update contract is unchanged. |
| Unauthenticated, unrelated or Host caller reads the Domits note | Existing backend private-feedback tests | 401/403; ordinary and Host responses omit the note. |
| Live schema or staff configuration is missing | No live verification in this review | Existing backend rollout prerequisites apply; schema errors surface through existing API errors and missing staff configuration fails closed. |

No critical gap with no test, no handling and no visible symptom was verified.

## Performance

One bounded text value is added to an existing request and database write. No extra request, query, list traversal, fan-out or cache is introduced. String normalization is linear in text length; normal UI input is capped at 500 characters. No live load or latency measurement was performed.

## Decisions and not in scope

- Reuse the existing create request and backend private field. A separate endpoint/write would introduce partial-save behavior without a requirement for it; the accepted consequence is that the note is submitted with the review.
- Note editing, a guest retrieval view and a staff inbox are deferred: this diff adds submission only.
- Backend migrations, staff-group provisioning, retention and API Gateway deployment are outside this frontend diff. Existing rollout prerequisites remain in [the backend review](2026-12-11-guest-private-feedback.md) and its linked runbook; this review does not certify their live completion.
- Browser layout, assistive-technology testing and deployed end-to-end behavior were not exercised. Component assertions verify accessible labeling and error wiring, not every browser or screen reader.
- Broad review-form refactoring is deferred: it is not needed to add one optional bounded field.

## Independent second opinion

A separate read-only reviewer examined the three-file diff and backend contract. It found no verified defects and agreed on validation, payload separation, existing privacy controls and reuse of generation guards. No disagreement. That reviewer did not execute tests or inspect live deployment.

## Validation

- Frontend, from `frontend/web`: `CI=true node node_modules/react-scripts/bin/react-scripts.js test --watch=false --runInBand --runTestsByPath src/features/review/tests/ReviewPage.test.js` — 101 passed, 1 skipped (opt-in screenshot export).
- Backend, from `backend`: `TEST=true node node_modules/jest/bin/jest.js --silent --runInBand --runTestsByPath test/ReviewSystem/domitsPrivateFeedback.test.js` — 28 passed.
- Total: 129 passed, 1 skipped. No application source changes made during review.
- Reviewed against the locally available acceptance reference named above; this review did not refresh the remote reference or certify a newer remote tip.


## Reviewer feedback follow-up (2026-12-14)

- Confirmed received/Host/public review projections exclude Domits feedback; existing ORM exclusion and explicit DTOs remain intact.
- Reworded visibility as access: the author is permitted by the backend, but there is currently no frontend retrieval view.
- Counter now uses normalized, trimmed length, matching validation.
- Extracted validateDomitsFeedback with early returns; removed the nested ternary. No new Sonar score is claimed.
- Linked parent issue #90 and completed PR #3718 title.
- Added [desktop component screenshot](evidence/private-feedback-ui/review-form-desktop.png), rendered by headless Chrome from the actual React test export with repository CSS and fixture data. This verifies the isolated form appearance, not a live authenticated flow or mobile layout.
- Frontend suite rerun with screenshot export enabled: 102 passed, none skipped. Includes the normalized-counter assertion. Added UTF-8 metadata to the HTML export so non-ASCII stars render correctly.
- These are local follow-up changes to reviewed commit fc078e87b; backend behavior is unchanged.

Final source verification after the UTF-8 export adjustment: 101 frontend tests passed, 1 opt-in export test skipped; whitespace checks passed.
