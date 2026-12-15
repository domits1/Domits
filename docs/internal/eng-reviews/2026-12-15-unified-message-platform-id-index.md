# feat(messaging): index on platformMessageId in unified_message

Pull request: fill in when opened
Scope: Email, SMS and WhatsApp channels (before the WhatsApp switch goes on)
Follows: #4251, where a reviewer asked whether this lookup has an index
Reviewed commits: the branch feat/unified-message-platform-id-index
Result: no blocking findings

## What changes

```
WhatsApp delivery status ──────────────┐
WhatsApp message (switch on) ──────────┴──▶ findByPlatformMessageId ──▶ new index on platformMessageId
```

No application code changes. The migration is run by hand with the runbook `dsql_unified_message_platform_id_index_runbook.md`.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | migration 006 | The existing unique index starts with `threadId`, so a lookup by message id alone can read the whole table. | Fixed by this migration. |
| P2 (8/10) | this migration | A unique index would fail to build when a message id is already stored in two threads. | Fixed: a normal index. |
| P2 (7/10) | this migration | The older migrations write the column without quotes, the entity uses `platformMessageId`. The name in the live database is not visible in the repo. | Covered: the first step of the runbook checks it and says when to stop. |
| P3 (7/10) | backend/ORM | A change in this folder deploys all Lambdas. | Accepted: no Lambda code changes. Wait for that deploy before merging something else. |

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Build the index | the job fails and leaves an invalid index | no, by hand | runbook step 6, then the rollback | nothing |
| Not applied yet | no index | no | the code works without it, only slower | nothing |

## Not in scope

- Removing message ids that are already stored twice.
