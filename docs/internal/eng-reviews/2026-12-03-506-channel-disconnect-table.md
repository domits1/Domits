# feat(channex): table for the switch-off state per listing on a Channex channel (#506)

Pull request: #4130
Issue: #506
Reviewed commit: staged diff on feat/506-channel-table (base acceptance at e9a94faf8)
Result: 1 blocking finding before the pull request, fixed; 1 blocking finding from review, fixed

This is the first of four pull requests for switching an OTA off for one listing (design note D5). Nothing in production reads or writes the table until the fourth one, so this one changes no behaviour.

```
PR 1 table + repository ─┐
PR 2 Channex calls      ─┼─▶ migration applied (runbook) ─▶ PR 4 route, labels, outbox hold + worker wiring
PR 3 worker step        ─┘
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | `docs/internal/tools/dsql_channel_integration_channel_runbook.md`, "What changes" | It said "the order against the code deploy does not matter". From PR 4 on, the outbox worker reads this table on every run for every listing with waiting changes (`isHeldForSwitchOff`). Deployed without the table, every listing fails in the run loop and no price or availability change reaches Channex, with only a "property failed" log line per listing. | Fixed: the runbook now says to apply it before the pull request with the disconnect route is merged, and why. |
| P1 (9/10), review (Mounir, Achraf, Karim) | `channelIntegrationChannelRepository.js`, `startDisconnect`; the unique index | The unique index was on `channexChannelId` alone and `startDisconnect` updated by channel only. An Airbnb channel carries several listings (D5), so switching listing B off while A was still DISCONNECTING overwrote A's row. A already had availability 0 on every OTA, but was never taken off and never got its full sync, so it stayed closed. | Fixed (3 Dec, Enes chose one row per listing): unique on `("channexChannelId", "domitsPropertyId")`, `startDisconnect` filters on both and leaves a row that is still DISCONNECTING alone, `findByChannexChannelId` became `findByChannelAndListing`. The smoke test now inserts two listings on one channel. PR 3 gets a lock per channel, because the mapping update replaces the whole set. |
| P3 (8/10) | the branch as one pull request | 36 files, +2399 lines, over the template's 1000. | Split into four pull requests (this one about 560 lines). The first three are not called by anything, so they merge in any order without the migration. |
| P3 (6/10) | `ORM/util/database/Tables.js` | The entity is registered before its table exists. | Accepted: `synchronize: false` (`backend/ORM/index.js:63`) and nothing queries the entity until PR 4, so TypeORM never touches the missing table. |
| P4, review (Karim) | the repository | "No comments in the code." | Partly: the Clean Code Standards say "comment why, not what". Comments that only said what the code does are removed; the ones that say why stay. |

## What already exists

- The other `channel_integration_*` tables and their hand-applied migrations with a runbook; this table follows the same quoted camelCase columns, `.js` record, `.sql` statements and separate rollback.
- `#setStatus` in `channexAriOutboxRepository.js`: the repository's updates are guarded on `status = 'DISCONNECTING'` the same way, so a disconnect that already ended is never moved back.

## Failure modes

| Path | Failure | Test | Handling | Visible |
|---|---|---|---|---|
| `startDisconnect` | two first requests for one listing on a channel insert at once | yes, unique index in the ORM test | the unique index refuses the second; PR 4's service re-reads the row | no, both requests get 202 |
| `startDisconnect` | a second listing on the same channel is switched off while the first is running | yes | each listing has its own row; neither is touched by the other | each card shows its own state |
| `startDisconnect` | the same listing is switched off again while it is running | yes | the update skips a DISCONNECTING row, the insert is refused, the route re-reads | no, 202 |
| `#updateWhileDisconnecting` | the row already left DISCONNECTING | yes | `affected = 0`, returns false | no |
| migration | an index job fails | runbook block 6 | rollback and start again | to the person applying it |

## Not in scope

- The route, worker wiring, labels and the outbox hold: PR 4. Its disconnect service still calls `findByChannexChannelId`; it must call `findByChannelAndListing(channexChannelId, listing.propertyId)` after merging this. Its tests mock the repository, so they would not catch the old name.
- The Channex calls and the worker step: PRs 2 and 3.
