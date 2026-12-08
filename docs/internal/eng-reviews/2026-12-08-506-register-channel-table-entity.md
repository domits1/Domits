# fix(channex): register the channel table with the shared integrations database (#506)

Pull request: [to fill in]
Issue: #506
Reviewed commit: staged diff on acceptance after #4197 (2 files)
Result: no blocking findings

Found in the acceptance live check of 8 Dec: the Health tab stayed Degraded ("oldest change waiting 107 min"). The three waiting rows were Emerald Estate's turn-on full sync. The ChannelManagement log showed, every minute since the turn-on:

```
Channex ARI outbox: channel disconnects failed   No metadata for "ChannelIntegrationChannel" was found.
Channex ARI outbox: property failed (2ba87147…)  No metadata for "ChannelIntegrationChannel" was found.
```

The channel management repositories open the database through `.shared/integrations/ORM`, whose entity list (`util/database/Tables.js`) is separate from `backend/ORM`'s. #4130 added `ChannelIntegrationChannel` to `backend/ORM` only. Every repository test mocks the database, so all suites stayed green while every live call on the table threw.

```
outbox run ─▶ runDisconnects ─▶ listDisconnecting        ─▶ throws (switch-offs never run)
           ─▶ per listing   ─▶ isHeldForSwitchOff     ─▶ throws before the claim (rows stay PENDING, attempt 0)
route      ─▶ switch-off    ─▶ findByChannelAndListing ─▶ throws (500)
listings   ─▶ keepRowInStep ─▶ rememberConnected       ─▶ throws (no ACTIVE rows, so no Disconnected cards)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P0 (10/10), live check | `.shared/integrations/ORM/util/database/Tables.js` | `ChannelIntegrationChannel` not registered: since #4138 every outbox run fails for any listing with waiting changes, and the switch-off and the channel rows fail too. Only Emerald had waiting rows (3 PENDING, checked 8 Dec), so no other listing's changes were held. | Fixed: the entity is registered. |
| P2 (9/10) | tests | A mocked repository cannot see a missing entity. | New `ChannelManagement/tests/sharedOrmEntities.test.js` reads the entity imports of every repository that uses the shared ORM and checks each is in the shared entity list, so the next new table fails the build instead of production. Red before the fix (exactly `ChannelIntegrationChannel` missing), green after. |

## What already exists

- `AutomatedMessaging/tests/sharedOrmEntities.test.js`: the same metadata-only DataSource check with a hand-kept list. The new test reads the repositories' imports instead, so it cannot fall behind.

## Failure modes

| Path | Failure | Test | Handling | Visible to the host |
|---|---|---|---|---|
| new table used by a repository | not registered in the shared list | yes (new) | build fails | no |

## After the deploy

- Check the Health tab: Emerald's three rows PROCESSED, Healthy.
- Recheck the Emerald card with the disabled test channel (was "Not connected", expected Disconnected once `rememberConnected` works).

## Not in scope

- Merging the two entity lists into one: a larger change across every Lambda that uses the shared ORM.
