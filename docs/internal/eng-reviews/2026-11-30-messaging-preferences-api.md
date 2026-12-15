# feat(messaging-preferences): read and save the host's inbox channels (#2260)

Pull request: #4079 (stacked on #4078)
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commit: staged diff on feat/messaging-preferences-api
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | inboxChannelPreferenceService.js `LOCKED_PLATFORMS` | A host could hide direct Domits guests and miss them. | Decided: DOMITS is always shown and returned as `locked`; switching it off answers 400. |
| P3 (6/10) | inboxChannelPreferenceRepository.js `saveForHost` | The upsert relies on the unique index (host_id, platform) from the table pull request. | Accepted: the table migration is applied before this pull request is merged; the runbook says so. |
| P3 (5/10) | index.js | The route works only after API Gateway has `/messaging-preferences` with GET, PATCH and OPTIONS. | Release step: add the resource with `DomitsCognitoAuthorizer` and Lambda proxy integration, then deploy `default`. Listed in the pull request. |

## Not in scope

- Filtering the inbox by these choices, and the settings screen. Each comes in its own pull request.

## Review answers (#4079)

- PATCH and CORS: `corsHeaders` in `index.js` already allows `GET,POST,PATCH,OPTIONS`.
- `isHost` with a real token: `getAuthenticatedUser` reads `custom:group` (and Cognito groups). A real host token passed the AutomatedMessaging health check on 25 Nov, which checks the same claim.
- Release order: #4078 merged and its migration applied, with both index jobs completed, before this pull request is merged.
- Sonar issues (await in the migration loop, repeated check queries in the runbook SQL): intentional, DSQL runs one DDL statement at a time and the check queries are run by hand.
