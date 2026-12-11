# Guest private feedback for Domits

Pull request: not identified in this chat
Issue: not identified
Reviewed commit: 88af44635
Comparison: origin/acceptance...HEAD (local acceptance tip 78d243514)
Result: no blocking findings. Four review passes complete; one conditional P2 rollout risk explained and accepted with a mandatory manual autocommit rollout. Decision approved by the user on 2026-12-11.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (7/10) | backend/ORM/migrations/20261027_domits_private_feedback.js:2-4,8-10 | The migration issues DDL for test and main without a transaction override or active-transaction guard. It fails if invoked inside one transaction on Aurora DSQL. No migration executor is configured in the application's DataSources, so this is a conditional rollout risk, not proof of a failing live deployment. | Accepted with explanation: user approved manual autocommit rollout on 2026-12-11. Apply and verify both schema changes before deploying the Lambda; transaction guards are deferred. |

Evidence: migration lines 3-4 say `for (const schema of ["test", "main"])` and `await runner.query(... ADD COLUMN IF NOT EXISTS domits_private_feedback TEXT NULL)`. Lines 9-10 repeat that shape for rollback. By comparison, `20261022_review_request_schedule.js:2` declares `transaction = false`, and lines 22-24 reject an active transaction. The installed TypeORM `MigrationExecutor.js:27` initializes `this.transaction = "all"`; this is the framework constructor, not an inferred application setting. [AWS documents the one-DDL-statement-per-transaction limit](https://docs.aws.amazon.com/aurora-dsql/latest/userguide/working-with-ddl.html).

## Architecture

The change extends the existing review entity, review creation transaction, controller authentication, and repository. It does not introduce another persistence system or another source of guest identity.

```text
POST /reviews + verified guest subject
  ▼ validate booking ownership and optional Domits note
  ▼ existing review creation transaction
review.domits_private_feedback (excluded from default ORM reads)
  ▲ explicit parameterized select
GET /reviews/{id}/domits-private-feedback
  ▼ author OR configured verified Cognito staff group
  ▼ narrow private-feedback DTO
```

`Review.js:24` declares `domits_private_feedback: { type: "text", nullable: true, select: false }`. `reviewRepository.js:335-337` selects the field explicitly and filters by a bound review ID. `reviewService.js:452-456` checks author-or-staff access and builds a narrow response. Host notes stay on the separate private-feedback projection.

## Code quality

Optional notes normalize CRLF, trim blanks to null, reject unsupported controls/types, and cap length at 500. The field is written inside the existing review transaction. Ordinary review DTOs remain explicit, providing another protection against accidental disclosure. No additional code-quality finding was verified.

## Tests and failure modes

Executed: `npm test -- --runInBand test/ReviewSystem/domitsPrivateFeedback.test.js test/ReviewSystem/handler.test.js test/ORM/reviewEntities.test.js` from backend. Result: 3 suites, 55 tests passed. Tests use ORM metadata and generated SQL as well as controller/service and transaction mocks; they do not execute live DSQL DDL or verify deployed API Gateway/Cognito configuration.

| New path / realistic failure | Test coverage | Handling / visible result |
|---|---|---|
| Create: blank, oversized, malformed or control-containing note | Yes | Blank becomes null; invalid input returns 400 before persistence. |
| Create: another guest's booking or spoofed identities | Yes | Booking ownership rejects unauthorized creation; verified identity and booking fields are used. |
| Persistence: note accidentally appears in ordinary reads | Yes, real ORM metadata/SQL plus response checks | Default selects omit it; ordinary/Host DTOs do not include it. |
| Private GET: host, unrelated guest, fake query staff flag or malformed group claim | Yes | 403; only author or verified configured staff group passes. |
| Private GET: no staff configuration or authentication | Yes | Fails closed: staff receives 403; unauthenticated caller receives 401. |
| Private GET: absent, deleted or rejected review | Yes | 404; no private content returned. |
| Private GET: database timeout | Existing authenticated-controller error handling; no new timeout-specific test | Existing 500 response; caller gets a generic visible error, not private database details. |
| Migration: active transaction, absent column or partial schema rollout | Only emitted SQL/order is tested; no active-transaction/live DSQL test | Accepted manual autocommit rollout is mandatory before Lambda deployment. `reviewService.js:689` includes the column on every create, even when null; deploying code before DDL can break all review creation. |
| Deployment: new Host-note route not provisioned / staff group not configured | Lambda route dispatch tested; live infrastructure unverified | API-level failure or safe staff denial. Verify API Gateway resources and Cognito configuration before rollout. |

No unhandled, untested, and silent critical gap was verified. Deployment prerequisites remain explicit gates rather than claimed completed checks.

## Performance

The dedicated read adds one parameterized lookup by the existing review ID. There is no list scan, per-row fan-out, unbounded collection, or new cache. Note size is capped and ordinary entity reads omit the field. No performance finding was verified; live latency/load was not measured.

## What already exists

- Reuse AuthManager's verified authorizer subject; ignore body/query identity and staff assertions.
- Reuse the review creation transaction and database retry wrapper.
- Reuse private DTO construction and existing controller exception handling.
- Keep Host private notes separate; the pre-existing domits-private-feedback route previously dispatched Host-note reads, and this diff changes that meaning while adding /private-feedback for Host notes. No repository frontend caller of either route was found. External consumers and API Gateway provisioning are unverified.

## Decisions and rollout prerequisites

Approved decision (2026-12-11): retain the nullable-column migration and require manual autocommit rollout. The alternatives were to add explicit transaction guards and tests before merge, or adopt a migration framework. Manual rollout matches repository practice and avoids expanding this backend-only change. The accepted consequence is an operator-enforced deployment gate rather than a code-enforced transaction guard.

### Required rollout order

1. Connect to the intended Aurora DSQL database with autocommit enabled and no active transaction. For psql, use `\set AUTOCOMMIT on`. Do not invoke this migration through TypeORM's default transaction-wrapped execution or wrap these statements in BEGIN/COMMIT.
2. Execute each statement separately, allowing it to commit before the next:

   ```sql
   ALTER TABLE test.review ADD COLUMN IF NOT EXISTS domits_private_feedback TEXT NULL;
   ```

   ```sql
   ALTER TABLE main.review ADD COLUMN IF NOT EXISTS domits_private_feedback TEXT NULL;
   ```

3. Verify both columns exist and are nullable text columns before deploying the Lambda:

   ```sql
   SELECT table_schema, column_name, data_type, is_nullable
   FROM information_schema.columns
   WHERE table_schema IN ('test', 'main')
     AND table_name = 'review'
     AND column_name = 'domits_private_feedback'
   ORDER BY table_schema;
   ```

   Expect exactly two rows, one per schema, with `data_type = text` and `is_nullable = YES`. If either schema change or verification fails, stop the application rollout. The ADD COLUMN statements are idempotent and can be retried separately after resolving the failure.
4. Configure `DOMITS_FEEDBACK_STAFF_GROUP` using a staff-administered Cognito group. Verify the API Gateway routes, including the new Host-note `/private-feedback` route and the changed `/domits-private-feedback` contract; check any external consumers before switching their route.
5. Deploy the Lambda only after schema verification. Smoke-test optional-note creation, author and staff reads, Host/unrelated-user denial, and absence of Domits notes from ordinary review responses. These live checks have not been performed as part of this review.

### Rollback

Roll back application code first. Prefer retaining the nullable column and its data when reverting the application. If a column removal is explicitly required, preserve any needed notes first and execute each schema's DROP COLUMN separately in autocommit, after verifying no deployed code still references it. Dropping the column destroys stored notes. Migration hardening and a migration framework remain deferred; this decision does not claim that transactional migration execution is safe.

## Independent second opinion

An independent read-only reviewer found no blocking auth/privacy defect and agreed that migration order, staff-group provisioning, and API route compatibility need explicit rollout checks. The reviewer treats migration handling as a deployment prerequisite rather than a proven broken runner, because this repository uses hand-applied migrations and no application migration runner is configured. This report adopts that distinction: the P2 finding is conditional on transactional invocation. No live outage or leak is asserted.

## Reviewer feedback follow-up (2026-12-11)

- Confirmed the reviewer's positive assessment of separate storage, default-query exclusion, author-or-verified-staff access, fail-closed staff configuration, and bounded optional plain-text validation.
- API compatibility: the existing `/reviews/{id}/domits-private-feedback` contract changes from Host notes to Domits notes; Host notes move to `/reviews/{id}/private-feedback`. The new resource must be provisioned in API Gateway before relying on it. No repository frontend caller was found; live resources and external consumers remain unverified. This remains a rollout prerequisite, not a completed infrastructure change.
- Migration: retained the approved manual autocommit decision and required schema-before-Lambda rollout order. No transaction-safety claim or migration hardening was added.
- Comment placement/style: removed all five comment lines newly introduced by this branch from `domitsFeedbackAccess.js` and `reviewService.js`, including the authorization heading above `getDomitsPrivateFeedback`. Existing comments outside this change remain. The staff-administered group requirement is preserved in this report's rollout instructions.
- Validation: comment-only code cleanup; no runtime behavior changed. The prior 55 passing targeted tests remain the review evidence; tests were not rerun for comment removal. Whitespace validation passed.

The quoted source line numbers above refer to reviewed commit `88af44635`; removing comments shifts working-tree line numbers without changing the quoted logic. The review outcome remains no blocking findings, with the conditional migration risk explained and accepted.

## Not in scope

- Frontend submission redesign and publication retries: already in acceptance, outside this branch diff.
- Live database, Cognito or API Gateway changes: a code review does not authorize deployment or live account changes.
- New migration framework, indexes or caching: disproportionate to one nullable bounded field and one ID lookup.
- Staff inbox/UI, note editing, audit/export/retention policy: no such flow is introduced in this backend-only diff; separate product decisions.
- Broad authentication refactor: existing authorizer trust boundary is reused; this diff does not accept client-supplied group flags.
