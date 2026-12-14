# Domits private feedback: pre-merge schema rollout

Pull request: #3699. Issue: #90.
Migration record: `backend/ORM/migrations/20261027_domits_private_feedback.js`.
Review: [guest private feedback eng-review](../eng-reviews/2026-12-11-guest-private-feedback.md).

## Why this must happen before merge

**Do not merge #3699 into acceptance until step 1 has passed for both test and main.** A push to acceptance triggers `.github/workflows/deploy.yml`. A change under `backend/ORM/`, including `models/Review.js`, selects a global rebuild and deployment of all enabled Lambda functions. Review creation always inserts `domits_private_feedback`, even when the guest omits the note. A missing column therefore breaks review creation after the deployment triggered by merge.

This runbook documents required operations; it does not assert that they have been performed. Record the operator, execution time, target cluster/database, and verification output in the PR before allowing merge. Do not include credentials or private feedback in that evidence.

## 1. Before merge: run both ALTERs separately and verify both schemas

Connect to the intended database using [the DSQL connection guide](./dsql_transitioning_docs.md). Confirm the cluster/region against the runtime SSM parameters `/aurora/dsql/host` and `/aurora/dsql/region`; confirm the database too. Both schemas are required, not just the schema selected by the current runtime.

Use a connection with autocommit enabled and no active transaction. In psql, use `\set AUTOCOMMIT on` and confirm `\echo :AUTOCOMMIT` prints `on`. Enabling autocommit does not finish a transaction already open: use a fresh connection with no pending transaction. Do not wrap the statements in BEGIN/COMMIT or invoke them through TypeORM's default transaction-wrapped migration execution. Aurora DSQL permits one DDL statement per transaction.

Run the first statement by itself and wait for success:

```sql
ALTER TABLE test.review ADD COLUMN IF NOT EXISTS domits_private_feedback TEXT NULL;
```

Then run the second statement by itself and wait for success:

```sql
ALTER TABLE main.review ADD COLUMN IF NOT EXISTS domits_private_feedback TEXT NULL;
```

Run this read-only verification query:

```sql
SELECT table_schema, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema IN ('test', 'main')
  AND table_name = 'review'
  AND column_name = 'domits_private_feedback'
ORDER BY table_schema;
```

Expect exactly these two rows (ordering shown):

| table_schema | column_name | data_type | is_nullable |
|---|---|---|---|
| main | domits_private_feedback | text | YES |
| test | domits_private_feedback | text | YES |

**If either ALTER fails, a row is missing, or either type/nullability differs, stop: do not merge.** `IF NOT EXISTS` does not correct an existing column of the wrong type. Resolve the cause and rerun verification; the ADD COLUMN statements can be retried separately. Partial success does not satisfy the gate. Retain the successful nullable column while fixing the other schema.

The schema preparation is backward-compatible with the old application and does not backfill or change existing notes. Attach the successful verification evidence to #3699 before merge.

## 2. Verify access configuration and API routes

Configure `DOMITS_FEEDBACK_STAFF_GROUP` with an exact Cognito group name whose membership is administered exclusively by Domits staff. Missing configuration safely denies staff reads; it does not grant fallback access.

Verify the authenticated GET resource `/reviews/{id}/private-feedback` exists in API Gateway and is deployed to the intended stage for Host-note reads. Verify the authenticated `/reviews/{id}/domits-private-feedback` resource too: its contract changes from Host notes to Domits-only notes. The Lambda dispatch map alone does not provision API Gateway resources. Check external consumers before switching their route; no repository frontend caller was found during review.

## 3. Merge only after the schema gate passes, then validate deployment

After step 1's evidence is recorded and access/routing prerequisites are ready, merge the PR. The merge triggers the Lambda deployment; do not treat deployment as a later opportunity to run the DDL. Monitor the deployment and smoke-test:

- Review creation with and without a Domits note.
- Author and authorized staff access to the Domits note.
- Denial for the Host and unrelated guests on the Domits-only endpoint.
- Host feedback through its separate endpoint.
- No Domits note in ordinary/public/Host review responses.

These live checks are separate from the 55 targeted tests recorded in the eng-review; neither live execution nor schema readiness is claimed by this document.

## Rollback

Prefer rolling back the application while retaining the nullable column and its data. Stop any rollout that would redeploy code referencing the column before considering removal; verify that no active Lambda/version still writes or reads it. A partial pre-merge schema change can also be left in place safely while the PR remains unmerged.

Only if column removal is explicitly required, preserve any needed notes first. Dropping the column permanently destroys those notes. After reverting all code that references it, use a fresh autocommit connection and run each statement separately, waiting for success between them:

```sql
ALTER TABLE test.review DROP COLUMN IF EXISTS domits_private_feedback;
```

```sql
ALTER TABLE main.review DROP COLUMN IF EXISTS domits_private_feedback;
```

Rerun the verification query from step 1; expect zero rows. If either drop fails, stop and investigate rather than deploying code that assumes a particular partial state. Before re-merging/redeploying the feature, complete step 1 again.
