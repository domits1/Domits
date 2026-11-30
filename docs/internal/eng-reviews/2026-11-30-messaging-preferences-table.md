# feat(messaging-preferences): add the unified_inbox_channel_preference table

Pull request: to be opened
Issue: messaging preferences (scope: a host chooses which channels show in the Unified Inbox)
Reviewed commit: staged diff on feat/messaging-preferences-table
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | 20261130_unified_inbox_channel_preference.sql | No CHECK on `platform`, so any string can be stored. | Accepted: the channel list grows (EMAIL, SMS); the API that writes the table validates the platform, as for the document tables. |
| P3 (5/10) | unified_inbox_channel_preference | Threads store one platform for Airbnb, Booking.com and Expedia (`CHANNEX`), so a host cannot switch one OTA off on its own. | Accepted: per-OTA choices need an OTA field on threads, which does not exist yet. |
| P3 (5/10) | ormConsistencyTestHelpers.js `SQL_TYPES` | The shared helper had no `boolean` type, so no ORM test could check a BOOLEAN column. | Fixed: added `boolean`. |

## Not in scope

- The API that reads and saves the choices, the inbox filter and the settings screen. Each comes in its own pull request.
- Applying the migration. It follows the runbook `docs/internal/tools/dsql_unified_inbox_channel_preference_runbook.md`.

## Review fix: SonarCloud duplication

SonarCloud failed the quality gate on new duplicated lines (4.5%, limit 3%): the `SOURCES` / `DROP_SOURCES` setup in the new entity test repeated the one in `documentRelationshipActivityEntity.test.js`.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | unifiedInboxChannelPreferenceEntity.test.js:45-56 | 12 lines copied from the document relationship test. | Fixed: `migrationSources(migration, MigrationClass)` in `ormConsistencyTestHelpers.js` builds the sources; both tests use it. |
