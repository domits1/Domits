# feat(messaging): table for the host's message templates (#2260)

Pull request: to be opened
Issue: #2260 (messaging preferences: "Templates. Create, update, and manage all of your message templates.")
Reviewed commits: the branch feat/message-templates-table
Result: no blocking findings

## What changes

```
unified_message_template
  id (uuid) ─ host_id ─ title (100) ─ content (text) ─ created_at ─ updated_at
  index: host_id
```

Today the inbox has no templates. `TemplateManager.js` and `store/templates.js` keep them in memory in `Hostchat.js`, which no route uses. This table is the first of three pull requests: the table, the API, then the Preferences page and the composer.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | .shared/integrations/ORM/util/database/Tables.js | UnifiedMessaging uses its own table list; without the entity every read fails, as in #4119. | Fixed: registered in both lists, with the guard test. |
| P3 (7/10) | migration | A unique title per host would block renaming one template to another's title in two steps and gives a confusing error. | Decided: not unique. A duplicate title does no harm. |
| P3 (6/10) | migration | `content` has no length limit in the database. | Accepted: the API limits it, as for messages. |
| P3 (5/10) | deploy | `.shared` changes, so the merge deploys every Lambda. | Release note: no other backend merge for 15 minutes after it. |

## What already exists

- The pattern, tests and runbook of `unified_inbox_channel_preference`.
- The unused `TemplateManager.js` and `store/templates.js`. Their four default texts can be offered as examples on the page.

## Failure modes

| Path | Failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Migration | index job fails | runbook step 2 | rerun the `CREATE INDEX ASYNC` | nothing, no code reads the table yet |
| Entity | differs from the SQL | yes (ORM consistency test) | the build fails | nothing |

## Not in scope

- The API, the Preferences page and the composer. Each comes in its own pull request.
- Removing the unused `Hostchat.js`, `TemplateManager.js` and `AutomatedSettings.js`.
