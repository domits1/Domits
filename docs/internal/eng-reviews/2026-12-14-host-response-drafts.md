# Host response drafts

Pull request: not supplied.
Issue: not supplied.
Reviewed commit: f2a3ac5c043baaac42f17b7ebae78f69c6b20ef6
Comparison: origin/acceptance...HEAD; base 3a9b79851714ad5b079d453559244ddf603e2581.
Review date: 2026-12-14.
Result: no blocking findings; one P3 finding fixed locally after user approval (option A).

## Findings

[P3] (confidence: 10/10) frontend/web/src/features/review/views/HostResponseForm.js:43: a saved/published success notice survives successful deletion.

Evidence at the reviewed commit:

- Line 43 sets `setNotice(saved.status === "draft" ? "Draft saved. It is not publicly visible." : "Response published.");`.
- Lines 57–62 execute `await deleteHostResponse(review.id);`, `setResponse(null);`, `onResponseChange?.(null);`, `setMessage("");`, `setEditing(true);`, and `setConfirmDelete(false);`; none clear notice.
- Line 116 renders `{notice && <p role="status">{notice}</p>}`.

Save or publish a response, then delete it in the same mounted component: the editor is empty but still announces that a draft is saved or the response is published. This is misleading feedback, not evidence that deletion failed or that a private draft leaked.

Decision: user approved option A on 2026-12-14. Fixed locally: clear notice at the start of save/publish/delete and announce "Response deleted." after successful deletion. Added parameterized draft-save/publish-then-delete regression checks for the pending and completed states. Alternative deferred fix was rejected in favor of correcting the misleading status now. The quoted evidence above describes the reviewed commit before this fix.

## Architecture

Component-level flow:

```text
Authorized Host review list
  ▼ eligible-review query + explicit includeDrafts=true
Host response form
  ├─ Save Draft ▶ POST /reviews/{id}/response
  ├─ Edit draft ▶ PATCH /reviews/{id}/response
  └─ Publish    ▶ POST /reviews/{id}/response/publish
                         ▼ authenticated controller + text validation
                  existing transaction and bounded retry
                         ▼ parent published-state/version conditional update
                         ▼ save existing response ID or create one
Public review reads ▶ default published-only attachment filter
```

Draft visibility is opt-in. `hostReviewRepository.js:31` calls `attachPublicDetails(database, reviews, true)` after the property-owner/active-manager eligibility query. `reviewRepositoryShared.js:69` defaults `includeDrafts = false`; its response filter selects draft/published only for the explicit opt-in. Public callers omit that flag. No verified privacy blocker.

The parent review update and response save share the existing transaction. The new conditional update checks published state and version, and returns a conflict before response persistence when no row matches. Response identity and timestamps survive draft editing and publication. Real concurrent DSQL transactions were not exercised.

## Code quality

The API preserves the default publish behavior for existing callers while mapping draft/edit actions to existing routes. No new storage or dependency is added. Normalization, text limits, authentication and errors reuse established paths. The verified issue is success-notice lifecycle cleanup; the Save Draft request also uses the existing Publishing busy label, a presentation limitation rather than a separate blocking issue.

## Tests and failure modes

| Path / realistic failure | Tests | Handling and user visibility |
|---|---|---|
| New draft or draft edit has invalid/blank/control-containing text | Existing backend and component validation coverage | Submission rejected; existing form gating/API errors apply. |
| Save/edit/publish request fails | Existing component/API error tests, plus draft happy-path test | Catch displays a visible alert and preserves input; no new draft-specific rejected-request test. |
| Unauthorized Host or inactive manager requests a review/draft | Backend query and service tests | Eligibility fails closed; 401/404 rather than private response data. |
| Draft accidentally reaches public attachment query | Explicit default/opt-in filter test and public review tests | Public calls select published, non-deleted responses only. No live end-to-end privacy verification. |
| Parent review changes during save | New zero-affected-row test | 409 before saving response; existing retry handles retryable database conflicts. Actual competing DSQL transactions untested. |
| Draft edit then publish loses identity | New backend lifecycle test | Existing response ID and original creation timestamp retained. |
| Save/publish followed by deletion | Existing deletion test plus two new notice-lifecycle cases | Now covered by draft-save/publish-then-delete regression tests: pending deletion clears the old status and successful deletion displays an accurate confirmation. |
| Network timeout after a committed save | No new ambiguous-timeout-specific test | Existing visible request error and reload/retry behavior; live delivery outcome unverified. |

No critical gap with no test, no handling and no visible symptom was verified.

## Performance

Draft attachment retains two parallel batched queries for ratings and responses; no per-review query loop is added. Saves add one indexed parent-row conditional update inside the existing transaction. Contention on the same review can yield conflicts and bounded retries; this is the accepted cost of serializing response writes with parent changes. No load or latency measurements.

## What already exists

- Reuse authenticated Host/manager authorization, existing draft/edit/publish routes and server text validation.
- Reuse the response table, unique review-response identity and soft deletion.
- Reuse transaction retries, public-response filtering, normalized input and form error handling.
- Extend the existing response editor and API helper rather than adding another response workflow.

## Not in scope

- Live DSQL contention, API Gateway provisioning and deployment: this is a source review and local test run.
- Autosave, response version tokens and conflict-resolution UX: no requirement introduced; existing bounded transaction semantics remain.
- Broad Host response form refactoring: not required for this bounded state addition.
- Draft deletion/recreation semantics already present on the base branch: not redesigned here.

## Independent second opinion

A separate read-only reviewer independently found the same stale-success-notice defect with confidence 10/10 and no architecture, privacy or performance blocker. No disagreement. It inspected source/tests and did not verify live infrastructure.

## Validation

- Frontend HostResponseForm.test.js and hostResponseAPI.test.js: 2 suites, 26 tests passed.
- Backend hostResponse.test.js and publicReviews.test.js: 2 suites, 83 tests passed. Total: 109 tests passed.
- Compared with the locally fetched acceptance reference above; no further remote refresh during this review.

## Approved fix validation

Frontend response form/API rerun: 2 suites, 28 tests passed, including both new regression cases. Backend behavior unchanged; prior 83 passing backend tests remain applicable. Combined applicable validation: 111 passing tests. Whitespace checks passed. Fix and report are uncommitted.


## Request-changes follow-up: stale tabs (2026-12-14)

Confirmed blocking defect in the reviewed version: Save Draft chose edit for an existing draft, while backend edit preserved the current stored status. After another tab published, that request could replace public text. Fixed locally by always sending draft intent from Save Draft; published responses reject draft intent with 409.

Added optional expectedUpdatedAt to the authenticated save request. The current editor always sends a version (or null for a new response). Within the existing transaction, a mismatched response version or unexpected existing response returns 409. Versions advance monotonically even for two writes in the same millisecond. Existing callers that omit the optional version retain their prior behavior; reload updated clients to receive version protection. The parent conditional update still serializes response-save transactions, and a retry rechecks the supplied response version.

Regression coverage exercises draft creation, publication in tab A, then stale draft save in tab B, and two edits from the same draft version. Conflict errors preserve typed text and tell the host to reload. New API assertions require the exact route and verify version serialization. The parent fixture now has updated_at=1500 and asserts the exact conditional update advances it to 1501. Moved attachPublicDetails into the import block. Draft saves now show Saving rather than Publishing. Updated PR title and Related Issue to #90; this feature does not close the whole parent issue.

Deployment: deploy the backend accepting expectedUpdatedAt before the updated frontend; the old backend rejects unknown body fields. No live deployment is performed or certified here.

Validation: frontend form/API suites: 30 tests passed. Public review suite: 47 tests passed. Host-response suite: 38 tests passed. Total applicable validation: 115 tests passed. Whitespace checks passed. Changes remain local and uncommitted.
