# Review alert notification delivery: engineering review

Pull request: #3907. Issue: [#90](https://github.com/domits1/Domits/issues/90).
Updated: 2026-12-15. Branch: `feat/review-alert-delivery`.
Result: confirmed delivery defects fixed locally; decisions below replace the pending decisions in the original review.

## Findings and decisions

| Finding | Resolution |
|---|---|
| Default notifier has no invoke method | Default to ReviewNotificationRepository, which implements the synchronous Lambda contract. Regression uses all default service dependencies, with only external database and Lambda I/O stubbed. |
| Both roles' preference keys applied to each recipient | Resolver returns userId and role. Owners use owner_negative_review for low/declining ratings; managers use manager_review_received or manager_low_review where applicable. Other event/role combinations retain default-enabled behavior because no matching preference exists. Owner role wins if an owner is also listed as manager. |
| Legacy boolean false bypasses email opt-out | Both boolean false and channel email false disable email for the recipient's role. |
| inApp false still inserts UNREAD | Decision: persist DISMISSED when the matching preference disables in-app delivery. This is explicit suppression of the in-app alert, not an email success marker. The unique row still serves as the at-most-once email claim. An unfiltered history query can include dismissed records; unread queries exclude them. No separate delivery ledger is introduced. |
| Real candidates lack ratings | Rules now carry overallRating from eligible reviews and previousRating/currentRating from the existing trusted trend result. Delivery retains its numeric allowlist and fixed dashboard URL. Event identities are unchanged. |
| Preference/user lookup failure permanently consumes claim | Perform both lookups before atomic insertion. Failures and missing email leave no claim and can be retried. Once an email attempt is claimed, uncertain sends remain non-retryable. |
| Recipient resolution failure looks like empty recipient set | Return a batch FAILED result and sanitized log; a successful empty resolution still returns []. Invalid input also returns FAILED. |
| Sibling Lambda preference import absent from deployment package | Retain local ReviewAlertPreferencesRepository using the existing ORM model. |

## Delivery contract and limits

Trusted event -> validation -> property/published review and active managers -> role-specific
preferences -> email lookup when enabled -> atomic UNREAD/DISMISSED insert -> single send attempt.
Only the insert winner sends. Replays preserve existing alert status and never resend.
Concurrent deliveries may repeat read-only lookups before arbitration.

A process crash after insertion can still lose the email. Ambiguous transport or acknowledgement
failures retain the claim. Manual reconciliation is required; do not delete claims to retry uncertain sends.
This preserves the existing at-most-once choice rather than promising exactly-once provider delivery.
When lookup fails, in-app alert creation is also deferred until a successful replay.

Content is limited to IDs, alert type, validated numeric ratings, event timestamp, and the fixed HTTPS
review dashboard link. No public review text or private feedback is included. Error logs omit dependency
payloads. No publication hooks, endpoints, frontend changes, or live migrations are included.

## Validation

Final verification: notification, rules, repository and Lambda import-boundary suites passed (167 tests).
After adding the explicit DISMISSED repository case, the notification suite passed again (29 tests).
`git diff --check` passed. Tests cover concurrent claims,
uncertain send failures, role-specific object and legacy preferences, safe dependency retries, resolver
failure, in-app suppression and real rule content. Live AWS/database delivery is not certified.

## Pull request metadata

Conventional title: `feat(reviews): deliver role-aware review alerts (#90)`.
PR description should cite this review record and state that tests use mocked external I/O.
The local changes must be pushed before the remote description claims these fixes are present.

- [x] Findings resolved or explicitly decided above.
- [x] Issue and review record identified.

## Persistence rollout follow-up

Retain the asynchronous-index tests for missing, local and DSQL host metadata. See the
[rollout instructions](../../../backend/infrastructure/review-alerts/README.md) for the required
publication-column migration before deployment and cursor-pagination endpoint follow-up.
The [storage review](2026-12-15-90-review-alert-persistence.md) covers persistence separately.
No live migration was run or claimed.

## Email wording follow-up: 2026-12-16

PR #3907 already uses `feat(reviews): deliver role-aware review alerts (#90)`.
The service now sends an alert-specific subject and readable plain text instead of
a JSON dump and enum subject. It includes valid guest or trend ratings and the fixed
review-dashboard link; missing scores are omitted. Review text and private fields
remain excluded. Tests cover each type, missing/invalid scores, real rule candidates
and the existing field allowlist. The publication-column migration remains required
before deployment; no live migration or email send was performed.

Validation: notification service, rules, repository and Lambda import boundary all passed:
4 suites, 172 tests. `git diff --check` passed. External I/O remained stubbed.
