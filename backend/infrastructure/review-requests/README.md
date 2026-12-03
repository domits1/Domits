# Automated review requests

## Reservation experience invitations

The same scheduled worker also reads durable BOOKING_PAID outbox events without
changing their messaging status. occurredAt is the confirmation transaction's UTC
epoch timestamp in milliseconds; booking.createdat is not a confirmation time.
It inserts GUEST_TO_PLATFORM review_request records with next_send_at exactly
10,800,000 ms later. Existing unique indexes preserve the first deadline across
duplicate events and deployments. No schema migration or new scheduler is needed.
The existing REVIEW_REQUEST_START_AT rollout cutoff and 30-day expiry also apply.
Deploy the updated frontend and ReviewSystem Lambda together before enabling
the existing schedule. Delivery occurs on the first worker run at or after the
deadline (normally within the existing 15-minute polling interval).

Account guests must log in; the form and API verify ownership and confirmed/paid
status without requiring checkout. Platform feedback is stored as SUBMITTED,
UNPUBLISHED and VERIFIED_RESERVATION, with no host reviewee. It is not published
or counted in property ratings. Existing communication preferences treat
reservation emails as enabled; no new preference category is introduced.
Claims, attempt limits and uncertain-delivery reconciliation follow the existing
policy below. SES SendEmail has no idempotency key in this integration, so an
uncertain email invocation is not automatically retried. Confirmation transactions
and confirmation email delivery are untouched.

The existing ReviewSystem Lambda processes at most 50 oldest eligible account
bookings every 15 minutes. The template creates an EventBridge rule, permission
limited to that rule/account, and execution-role permissions limited to GetUserInfo
and EmailNotificationService in the same AWS account and region. No public send
endpoint is added. ScheduleState defaults to DISABLED.

## Deployment configuration record

Verified configuration supplied by the owner on 2026-12-02:

- ReviewSystem timeout: **120 seconds**.
- ReviewSystem memory: **256 MB**.
- Required review_request columns exist in **main and test**.
- Unique indexes on **(booking_id, review_type, guest_id)** exist in both schemas.

These are owner-provided verification results, not new live checks performed by
this change. Full-batch execution capacity has **not** been validated. A configured
120-second timeout is not evidence that 50 sequential bookings finish in one run.

## Processing and failure behavior

REVIEW_REQUEST_START_AT is a positive epoch timestamp in milliseconds. Missing or
invalid configuration fails selection closed. Only checkouts at or after rollout
and within 30 days qualify. Requests expire 30 days after checkout. Cognito account
UUIDs qualify; OTA/import prefixes and dbw- site guests do not.

Each atomic claim increments send_count while changing OPEN to SENDING. At most
three processing attempts are allowed. Retryable preparation failures release the
claim to OPEN without resetting the count; exhausted attempts are FAILED. Candidate
selection excludes exhausted OPEN requests before the oldest-first LIMIT 50.
Missing email and confirmed unknown/deleted users are terminal FAILED outcomes.
Malformed responses, transport failures and temporary lookup errors are retryable
only before email invocation. Terminal lookup failures do not require email
reconciliation. Retries stop at expiry or the attempt limit.

Email invocation errors and acknowledgement failures are never automatically
retried. Delivery may have succeeded. FAILED/SENDING requests with uncertain
outcomes require manual reconciliation with EmailNotificationService logs before
any explicitly authorized retry. Publication can mark a request COMPLETED while
an email is in flight; conditional release/acknowledgement never reopens completion.
Use [reconciliation.sql](../../ORM/migrations/reconciliation.sql) with a bound
stale_before_epoch_ms value; terminal preparation failures can be distinguished
from uncertain delivery by structured events/codes and requiresReconciliation.

The Lambda timeout **must exceed 30 seconds**. The worker starts no new claim
below 30 seconds remaining and checks again before delivery below 25 seconds.
Each synchronous dependency invoke has a 10-second abort signal and SDK retries
are disabled. A budget stop emits REVIEW_REQUEST_TIME_BUDGET_EXHAUSTED with
remainingTimeMs, processedCount and unprocessedCandidateCount. No personal data
is logged. Slow database calls, process crashes and uncertain sends can still
leave SENDING requests requiring reconciliation.

## Deployment checklist

- [ ] Keep this branch/PR and squash merge to avoid retaining removed manual email
      artifacts in the destination branch's history.
- [ ] Confirm the target AWS account, region, ReviewSystem ARN, role, log group,
      database schema (main or test), dependency functions and SNS topic belong to
      the intended environment. This rule/function naming scheme assumes isolated
      account/region deployments; do not install acceptance and production stacks
      against shared resources in the same account/region.
- [ ] Set REVIEW_REQUEST_START_AT to the approved rollout epoch in milliseconds.
- [ ] Set FRONTEND_URL explicitly to this environment's origin. The production
      default remains https://domits.com; acceptance must not rely on that default.
- [ ] Reconfirm the existing columns in both schemas: id, booking_id, property_id,
      host_id, guest_id, review_type, status, requested_at, expires_at, completed_at,
      created_at, updated_at, last_sent_at, next_send_at, claimed_at, send_count.
      Existing definitions: backend/ORM/migrations/20260930_create_reviews.sql.
      No schema migration is required by this change.
- [ ] Reconfirm valid unique indexes on (booking_id, review_type, guest_id) in
      both main and test; insert-or-ignore relies on these indexes.
- [ ] Reconfirm timeout 120 seconds and memory 256 MB on the actual function.
      Timeout must exceed the 30-second safety threshold. Retain the configured
      values pending capacity validation; do not infer capacity from configuration.
- [ ] Validate a full batch of 50 in an isolated test environment with controlled
      notification dependencies. Measure database and dependency latency, memory,
      total duration, attempt counts, and remaining candidates after budget stops.
      This validation is pending; do not send real guest emails to perform it.
- [ ] Deploy ReviewSystem code first. Then deploy template.yaml with the existing
      ReviewSystemLambdaArn, ReviewSystemRoleName and AlarmTopicArn, keeping
      ScheduleState=DISABLED. The Lambda log group must already exist.
- [ ] Confirm the 15-minute scheduler targets only the intended environment's
      Lambda and has the expected invocation permissions.
- [ ] Verify SNS subscribers and alarms for Lambda Errors, EventBridge failed
      invocations and RequiresReconciliation. Watch structured budget warnings for
      backlog/capacity pressure and preparation failures for exhausted attempts.
- [ ] Only after checks and full-batch validation pass, obtain operational approval
      for controlled activation in the intended environment. Observe initial runs;
      disable the rule if failures/backlog grow. Never reset uncertain sends as
      part of automatic recovery.

No infrastructure deployment, scheduler activation, schema modification or real
email sending is performed by these changes/tests. Sequential awaits deliberately
limit notification concurrency and preserve per-booking failure isolation.


## Shared email Lambda deployment owner and order

**Puok Kamler (@PuoK24), the PR #3648 author,** owns the manual deployment of
EmailNotificationService-source/index.mjs to this environment's existing
EmailNotificationService Lambda, or explicitly hands it off to an operator with
AWS deployment permissions. Do not assume the standard CD workflow deploys this
copy: it only packages functions under backend/functions with metadata.json.

Deploy the shared email Lambda **after PR approval and before deploying the
ReviewSystem HTML invitation producer or enabling its scheduler**. Validate the
optional htmlBody contract with controlled example.com test data in an isolated
environment: HTML plus plain-text fallback, existing text-only callers, and generic
failure responses with detailed diagnostics retained in logs. The PR author must
record environment, deployed version and verification before controlled activation.
If ReviewSystem is already deployed, keep the review scheduler disabled until this
consumer deployment and verification are complete. No deployment has been performed
as part of this change.


## Property-level review scheduling

Before deploying this scheduling feature, apply the existing
backend/ORM/migrations/20261022_review_request_schedule.js migration through the
normal migration process. Verify property.review_requests_enabled and
property.review_request_delay_hours in both schemas. Defaults are enabled and
zero hours; confirm intended property opt-ins before controlled activation.

Aurora DSQL requires nullable ADD COLUMN statements followed by separate SET
DEFAULT statements. Each statement must commit independently, with no enclosing
transaction. The migration declares `transaction = false` and rejects an active
transaction. With TypeORM, use `migrationsTransactionMode: "each"` or `"none"`;
the repository does not automatically apply these migration records.

Apply and verify **test first**, then run the equivalent four statements for
`main` only after test verification succeeds. In a psql session with autocommit
enabled, execute each line independently:

```sql
ALTER TABLE test.property ADD COLUMN IF NOT EXISTS review_requests_enabled BOOLEAN;
ALTER TABLE test.property ALTER COLUMN review_requests_enabled SET DEFAULT TRUE;
ALTER TABLE test.property ADD COLUMN IF NOT EXISTS review_request_delay_hours INTEGER;
ALTER TABLE test.property ALTER COLUMN review_request_delay_hours SET DEFAULT 0;
```

Verify the catalog before proceeding to main:

```sql
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'test' AND table_name = 'property'
  AND column_name IN ('review_requests_enabled', 'review_request_delay_hours');

SELECT COALESCE(review_requests_enabled, TRUE) AS enabled,
       COALESCE(review_request_delay_hours, 0) AS delay_hours
FROM test.property
WHERE review_requests_enabled IS NULL OR review_request_delay_hours IS NULL
LIMIT 5;
```

Expect two nullable columns with defaults true and 0. Existing NULL preferences
remain NULL in storage and behave as enabled / zero hours through repository
fallbacks and candidate SQL COALESCE. Explicit false and nonzero delays remain
effective. No backfill is required. A missing column is not equivalent to NULL:
complete the DDL before deploying the model. Record the cluster, test result and
operator before applying main. As of the 2026-12-02 feedback fix, live execution
is **unverified**: the local AWS CLI has no credentials. Unit tests and AWS syntax
documentation do not establish that the migration ran on the target cluster.

Reference: [Aurora DSQL ALTER TABLE syntax](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/alter-table-syntax-support.html).

Authorized property managers can enable/disable invitations and choose a delay
of 0, 24, 48 or 72 hours after checkout. Candidate SQL filters disabled/not-yet-due
properties before the batch limit. Fresh settings are checked before claiming
and again before email delivery. A settings change before delivery releases the
unsent claim while retaining its processing-attempt count; concurrent COMPLETED
requests are never reopened. Existing uncertain sends are never automatically reset.

Pausing a property affects future attempts; it cannot recall an in-flight email.
To pause the whole worker, disable the EventBridge rule. Retain the rollout cutoff,
claim state and reconciliation evidence during rollback. Deploying this code does
not itself enable the scheduler or prove full-batch execution capacity.
