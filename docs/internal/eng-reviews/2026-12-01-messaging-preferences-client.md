# feat(messaging-preferences): add the messaging preferences client (#2260)

Pull request: to be opened (after #4091)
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
