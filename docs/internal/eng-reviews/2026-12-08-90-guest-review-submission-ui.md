# Guest review submission and publication UI

Pull request: #3685
Issue: #90
Reviewed commit: baf92d136
Comparison: origin/acceptance (397fd4d50)...HEAD
Result: 2 P2 findings; recipient safeguard finding resolved by removing the one-off script following user decision A. Stale submission response finding also fixed following user decision A; all 83 ReviewPage tests passed across the full and focused runs. No remaining blocking findings. Initial fixes committed in c157d9c99.

## Findings

Evidence refers to reviewed commit baf92d136; decisions describe follow-up changes.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | frontend/web/src/features/review/views/ReviewPage.js:181-189,244-257 | Old submission responses mutate the next reservation form after a query/target change. | Fixed in working tree: generation guards cover create/edit/publication/retry success, error and finally callbacks. Deferred-response regressions added. |
| P2 (10/10) | backend/send-test-review-invite.mjs:16-23 | Test-recipient guard checks a different address from the actual send target. | Resolved in working tree: user selected A; removed backend/send-test-review-invite.mjs. No reusable sender added. |

### 1. Stale submission response crosses reservation boundaries

Verification quotes:

- ReviewPage.js:181: `const result = await publishReview(id);`; lines 182-185 then unconditionally call `setAwaitingApproval`, `setPendingPublicationId("")`, `setForm(INITIAL_FORM)` and `setIsSubmitted(true)`.
- Lines 244-251 await `createReview({ bookingId, ... })`; lines 256-257 then execute `setPendingPublicationId(draft.id);` and `await publishSavedReview(draft.id);` without checking the current target.
- The target-change effect at lines 74-86 resets eligibility/submission/form state; its cleanup at lines 158-160 only sets the effect-local `active = false`. That flag guards eligibility and property-summary loading, not submission callbacks.
- Lines 163-164 include bookingId, reviewId and location.search in the effect dependencies. The same ReviewForm instance can therefore change targets as the URL query changes.

Scenario: submit reservation A, keep its create/publication promise pending, navigate to reservation B while the same route component remains mounted, then resolve A. A's handler can replace B's form with an old publication retry or success screen. An old failure/finally can also overwrite the new form's error/busy state. Disabling form controls does not cancel URL navigation or scope promises to a target. Existing tests cover publication retries on one target, not a delayed response after a target change.

The baseline already had an unscoped success state. This finding specifically flags the new saved-publication/retry state and additional publish request crossing targets; it does not claim the entire race originated in this diff.

Recommendation: scope every create/update/publish attempt to the current target and generation; ignore stale success, error and finally callbacks. Do not equate aborting a browser request with rolling back a server write. Add deferred create/publication cases that switch bookingId and verify B remains unchanged.

### 2. Test script does not enforce its actual recipient

Verification quotes:

- send-test-review-invite.mjs:8: `"SELECT * FROM main.booking WHERE id = $1",`.
- Lines 16-18 check `booking[0].guest_email` against a hardcoded test address and throw `"Unexpected test recipient"` on mismatch.
- Lines 22-23 construct the normal notifier and call `await notifier.send(booking[0]);`.
- reviewRequestNotifier.js:14: `const body = await this.repository.getGuest(booking.guestid);`.
- Line 24 selects the Cognito user's email Attribute; lines 46-48 call `this.repository.sendEmail({ toEmail: email, ... })`.

If the booking's copied email matches the test address but the account email differs, the guard passes and the real account receives the test invitation. The script also bypasses the scheduler's request claim/completion path, so rerunning it is not protected by scheduler deduplication. No script-specific test checks recipient mismatch. The operator sees a generic success message rather than the mismatched destination: this is a critical gap in the script's intended recipient safeguard (no mismatch test, effective mismatch handling, or visible mismatch indication).

Recommendation: remove this personal one-off sender from the PR. If a reusable tool is required, inject a sender that checks the final toEmail against explicit input before any external send; avoid embedding a personal address and production schema choice in the tool. No script execution or email send was performed during this review.

## What already exists

- createReview, publishReview, getEditableReview and updateReview reuse authenticated review APIs. Backend moderation, authorization, duplicate prevention and persisted verification remain authoritative.
- Publication API checks both status and publication_status, and distinguishes pending approval from published success. The pendingPublicationId state reuses the saved draft on an in-page retry.
- Existing Pages sidebar, booking eligibility helpers, property-summary service, and scoped CSS modules are reused. The layout adds category star controls, hover previews, field validation and responsive breakpoints.
- The notifier already looks up recipient details from the account service; the new script's separate booking-email check does not control that contract.

## Four passes (original reviewed version; follow-up resolutions below)

- Architecture: create/publish is a two-request workflow; server writes can finish after the UI changes target. The test sender crosses database/account/email boundaries without validating the final recipient.
- Code quality: hardcoded category labels overlap ReviewsSection's list. Backend categories are active database keys; deployment drift could reject a submission. This is a risk, not a verified current key mismatch. No speculative blocker raised.
- Tests: strong single-target submission, retry, moderation-confirmation, category-required, keyboard and validation coverage exists. Target-change submission and script recipient-mismatch paths are missing.
- Performance: one additional property summary fetch per eligible booking is bounded and asynchronous; its failure retains fallback details. Booking eligibility still loads the guest booking collection (existing behavior). No verified new performance blocker; no production timing measurements performed.

## Failure modes (original reviewed version; follow-up resolutions below)

| New path | Realistic failure | Test | Handling / user visibility |
|---|---|---|---|
| Create then publish | Publication request fails after create succeeds | Existing retry test | Saved draft ID retained; explicit error and Retry publication button. |
| Create response | Missing/invalid saved review ID | Existing test | Fail closed; directs guest to review history before resubmitting. |
| Publication response | Pending approval vs published vs invalid state | Existing API/form tests | Validates state pair and displays accurate approval/published message. |
| Async submission | Target changes before old create/publish completes | Missing | Old state can replace new form (finding 1). |
| Category submission | User omits a category | Existing test | Blocks submit, focuses missing input and shows error. |
| Category contract | Database category definitions differ from static UI | No integration evidence | Backend rejects unsupported keys; error shown. Actual mismatch unverified. |
| Property summary | Lookup fails or returns after eligibility effect closes | Existing fallback code; no dedicated network-failure test inspected | Catch retains reservation fallback; active guard prevents stale summary update. |
| Local image URL | HTTP localhost image reaches non-local email reader | Local URL/helper tests limited | Client may not load image; text fallback exists. No current deployment misconfiguration established. |
| Test sender | Booking email differs from account email | Missing | Guard checks wrong source; sends to account email (finding 2). |
| Page layout | Narrow viewport or keyboard focus reveals layout issue | Keyboard tests and responsive CSS; no browser/device evidence | Visual responsiveness remains unverified. |

## Diagrams

Component/data flow:

```text
Booking URL + authenticated guest
  ▼
Existing booking eligibility + optional property summary
  ▼
Review form + category ratings
  ▼
createReview ▶ saved draft ID ▶ publishReview
  ├─ failure ▶ saved-ID retry screen
  ├─ pending approval ▶ awaiting-approval screen
  └─ published ▶ published screen

Target A pending request
  ├─ URL changes ▶ target B resets form
  └─ A resolves ▶ generation mismatch ▶ ignore stale callback

One-off test sender removed; no additional email send path remains.
```

State view: form ▶ saving draft ▶ publication pending ▶ awaiting approval/published; failed publication returns to retry for the same saved ID. Target changes must invalidate callbacks as well as reset state.

## Independent second opinion

Independent reviewer confirmed the recipient finding at 10/10 and the target-change finding at 9/10; the final report adopts these scores. No disagreement. Hardcoded category keys remain an unverified drift risk, not a proven production mismatch. No additional blocking frontend/performance finding was verified.

## Validation

- On the same reviewed code during the preceding merge: frontend ReviewPage suite passed, 74 tests; backend invitation/publication suites passed, 27 tests (101 focused tests total).
- git diff --check passed during this review. No fresh rerun of unchanged tests was needed to identify the uncovered paths.
- Source review only for the two findings. No live database/AWS invocation, email send, production workload test, or authenticated browser/device verification.

## Not in scope

- Implementing fixes before decisions: invoked skill requires a separate decision for each issue.
- Redesigning backend moderation/approval: existing server state machine is reused.
- Existing acceptance-only guest-history changes: excluded from this branch delta.
- Live test invitation sending and personal/test data management: not required or authorized by this review.
- Category API/schema redesign: no verified key mismatch; record risk rather than invent a defect.
- Screenshots and manual responsive signoff: still required evidence for visual readiness; CSS breakpoints alone do not establish it.

## Follow-up decision: one-off test sender

User selected A: remove the personal sender script from this PR. Deleted backend/send-test-review-invite.mjs. Repository search found no executable/config references to it; remaining mentions are historical evidence in this review record. No email was sent and no database was accessed. No new tests are needed for removal of this unreferenced one-off utility; git diff --check passed.

## Follow-up decision: stale submission callbacks

User selected A: scope callbacks to the active target/request generation. The generation changes when eligibility/target effects start or clean up, and when a submission or retry begins. Each asynchronous create/edit/publish callback checks its generation before setting state; stale create results do not initiate publication. Target changes reset busy and approval state. Older catch/finally handlers cannot change a newer submission's errors or busy state. A server write already in progress may still complete; ignoring its response does not imply server cancellation or rollback.

Regression coverage exercises delayed creation, publication and publication-retry success/failure after changing reservation; a newer submission remaining busy after an old publication completes; and delayed edit success/failure after switching back to booking creation. Independent follow-up inspection confirmed both fixes with no remaining blocker. Validation: the full ReviewPage run passed 80 tests; the subsequent focused run passed the 3 additional tests (83 distinct tests passed). git diff --check passed. No live server write or email send was performed.

## Follow-up: URL policy and PR feedback

- Base conflicts: fetched acceptance and confirmed it is an ancestor of this branch; GitHub reported PR #3685 mergeable. No new merge needed.
- Dev sender: backend/send-test-review-invite.mjs was already removed in c157d9c99.
- Credentials: the reviewed helper already rejected URL username/password fields; this part of the feedback was stale. Added explicit credential regression coverage anyway.
- Valid URL-policy concern: restored httpsUrl to strict credential-free HTTPS. Email frontend, image and logo URLs share reviewEmailUrl, which permits HTTP only for the exact localhost hostname when NODE_ENV=development and ALLOW_LOCAL_REVIEW_EMAIL_URLS=true. Production ignores the opt-in flag; arbitrary HTTP and credential-bearing URLs remain rejected even in development. The notifier image-base validation and scheduler pre-claim frontend validation use the same policy, so rejected HTTP/credential configurations fail before selection or claiming.
- Local usage: set both NODE_ENV=development and ALLOW_LOCAL_REVIEW_EMAIL_URLS=true; do not enable these in deployment configuration. No environment/config files changed.
- Eng-review checkbox: GitHub already showed it checked, with this report linked. The review was performed after PR creation, as recorded in chat; no claim of an earlier review is established by this check.
- Validation: invitation, notifier, scheduler and review service suites passed (4 suites / 290 tests); git diff --check passed. Implemented in the URL-validation follow-up commit. No real email send, database access or AWS invocation performed.
