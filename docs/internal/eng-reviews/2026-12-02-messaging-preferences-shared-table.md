# fix(messaging-preferences): register the channel preference table in the Lambda ORM list (#2260)

Pull request: to be opened
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
Reviewed commits: staged diff on fix/messaging-preferences-shared-table
Result: no blocking findings

## What went wrong

`GET` and `PATCH /messaging-preferences` answered 500 on acceptance. The UnifiedMessaging Lambda connects through `backend/functions/.shared/integrations/ORM`, which has its own `Tables` list. #4078 added `UnifiedInboxChannelPreference` to `backend/ORM/util/database/Tables.js` only, so TypeORM in the Lambda had no metadata for the entity and every query on it failed. The unit tests mock the repository, so none of them used the real list.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | backend/functions/.shared/integrations/ORM/util/database/Tables.js | The entity is missing from the list the Lambda uses. | Fixed: added next to `UnifiedThread` and `UnifiedMessage`. |
| P2 (8/10) | UnifiedMessaging tests | Nothing checks that the entities UnifiedMessaging repositories use are in the Lambda's list. AutomatedMessaging already has such a test. | Fixed: `data/sharedOrmEntities.test.js` builds the TypeORM metadata from the shared list and checks Booking, Property, UnifiedThread, UnifiedMessage and UnifiedInboxChannelPreference. It fails without the fix. |
| P3 (6/10) | deploy.yml | A change under `backend/functions/.shared/` rebuilds every Lambda. | Accepted: that is how shared changes are deployed today; the change only adds an entity. |
| P3 (5/10) | two `Tables` lists | Keeping two lists in step is easy to forget, as this showed. | Not in scope: merging them touches every Lambda's build. The new test catches it for UnifiedMessaging. |

## Not in scope

- Merging `backend/ORM` and the `.shared` ORM copy into one list.
- The API Gateway authorizer on `/messaging-preferences`. It was set in the console but not deployed; it is deployed now and answers 401 from API Gateway without a valid token.
