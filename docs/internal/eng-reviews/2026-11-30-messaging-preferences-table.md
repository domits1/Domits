# feat(messaging-preferences): add the unified inbox channel preference table (#2260)

Pull request: #4078
Issue: #2260 (messaging preferences: a host chooses which channels show in the Unified Inbox)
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

## Review fix: the update path of the upsert

Review on #4079 noted that the smoke tests only used `ON CONFLICT DO NOTHING`, while the API saves with `ON CONFLICT (host_id, platform) DO UPDATE`.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | 20261130_unified_inbox_channel_preference.sql smoke blocks | The DO UPDATE path was never run on DSQL; the repository test only mocks the query builder. | Fixed: each smoke block now upserts the `WHATSAPP` row with DO UPDATE and checks there are still two rows and the value changed. Test checks the statement. |
