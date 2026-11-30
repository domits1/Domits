# feat(messaging-preferences): read and save the host's inbox channels

Pull request: to be opened (stacked on the table pull request)
Issue: messaging preferences (scope: a host chooses which channels show in the Unified Inbox)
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
