# feat(messaging-preferences): add the messaging preferences client (#2260)

Pull request: to be opened (based on acceptance; the client only calls the API, it does not need #4079 or #4091 merged first)
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commit: staged diff on feat/messaging-preferences-client
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | messagingPreferencesService.js `request` | Without a token the request would reach API Gateway and fail with 401. | Fixed: `requireMessagingToken` stops it before `fetch`. Test added. |
| P3 (5/10) | messagingService.js | `UNIFIED_MESSAGING_API` is now exported so the new client does not repeat the URL. | Accepted: no behavior change. |

## Not in scope

- The settings screen that uses this client. It comes in its own pull request.

## Second change: runbook status

The migration runbook's Status section now says the table was applied in `test` and `main` on 2026-12-01.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | dsql_unified_inbox_channel_preference_runbook.md Status | The table, the unique index job and `indisunique`/`indisvalid` were checked in both schemas; the result of the last smoke query was not written down. | Accepted: the smoke statements run inside `BEGIN ... ROLLBACK` and leave nothing behind. |
