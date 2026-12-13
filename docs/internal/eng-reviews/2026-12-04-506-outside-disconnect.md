# feat(channex): notice a switch-off in Channex itself and import a channel's existing bookings (#506, #3582)

Pull request: #4152
Issue: #506, #3582
Reviewed commit: feat/506-outside-disconnect, one eng-review per commit (staged diff), base acceptance after #4138
Result: no blocking findings

Follows the switch-off (#4130, #4132, #4133, #4138). Two gaps a real host would hit on Wed 9 Dec: a channel switched off or removed in Channex itself kept showing its old state, and bookings made on the OTA before connecting never reached Domits.

```
GET /host/listings, POST …/refresh, per listed channel (in parallel):
  Channex active, no row            ─▶ import existing bookings ─▶ done? save ACTIVE row
  Channex active, row DISCONNECTED  ─▶ import existing bookings ─▶ done? row back to ACTIVE
  import must be tried again        ─▶ no write: the next load of the tab tries again
  Channex inactive, row ACTIVE      ─▶ NEEDS_ATTENTION, attentionReason DISCONNECTED_OUTSIDE_DOMITS
  row ERROR, channel not inactive   ─▶ NEEDS_ATTENTION, attentionReason DISCONNECT_FAILED
  row ERROR, channel inactive       ─▶ DISCONNECTED (nothing left to fix)
rows whose channel is no longer on the listing ─▶ card from the row (taken off, or removed in Channex)

import (load_future_reservations): no action (Vrbo) ─▶ done; Airbnb ─▶ one call per Airbnb listing id in the
mappings; others ─▶ one call; temporary failure ─▶ try again later; refusal ─▶ logged, done
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | `keepRowInStep` | Two loads of the tab at once both insert the ACTIVE row; the loser's unique refusal was logged as `CHANNEX_DISTRIBUTION_CHANNEL_ROW_FAILED` although nothing was wrong. | Fixed (Enes, 4 Dec): `rememberConnected` treats 23505 and DSQL's 40001 as "already remembered" through the shared `isLostInsertRace`; real failures still throw and are logged. The provisioning service moved to the same helper in a refactor commit. |
| P3 (7/10) | `GET /host/listings` | The read route now writes: an ACTIVE row once per channel, and DISCONNECTED → ACTIVE on reconnect. | Accepted (Enes, 4 Dec): the tab always loads through this route, so detection needs no extra call; at most one small write per channel, and a failed write never fails the answer. |
| P3 (7/10) | `readChannels` | A first-seen channel now waits on Channex (read the channel, then the import, 8 s timeout each). Three channels one after the other could pass API Gateway's 29 s. | Fixed: the channels of a listing are handled in parallel, so one listing waits at most about 16 s on a hanging Channex, and only the first time. |
| P2 (9/10), review (Rakib, Mounir) | `importExistingBookings` | Each Domits listing on an Airbnb channel imported every Airbnb listing id on it, so N listings made N×N calls on the first load, and a slow Channex could pass the 29 s gateway limit. | Fixed (7 Dec): only the Airbnb listing ids mapped to this listing's own rate plans (read from `channel_integration_room_type` and `_rate_plan`, once per load and only when an import is needed). Tested. |
| P2 (8/10), review (Mounir) | `importExistingBookings` | A refused import (4xx) counted as done: the channel was saved ACTIVE and the old bookings were never imported, with only a log line. | Fixed (7 Dec, Enes: save and flag for the team): the row is saved with `lastErrorCode` `CHANNEX_IMPORT_REFUSED` (no retry on every load), the refusal is logged as `CHANNEX_EXISTING_BOOKINGS_IMPORT_REFUSED` for an alarm, and the design note has the manual re-run. Tested. |
| P4, review (Rakib) | `rememberConnected` | Does the real table accept `ACTIVE`; and add `?? []` on `actions` / `ratePlanMappings`. | No change: `status` is `VARCHAR(20)` without a check constraint (migration applied 4 Dec), and `getChannel` already returns `[]` for both when Channex leaves them out. |
| P3 (7/10) | `importExistingBookings` | A whole Booking.com channel can carry other listings; its import also loads their reservations. | Accepted: a booking's id is calculated from the Channex reservation id, so a reservation already in Domits is found, not duplicated. |
| P4 (8/10) | `channelDisplayLabel` | `channelDisplayLabel` had no caller left after the service switched to `channelDisplayState`. | Removed in a refactor commit (Enes, A). |
| P4 (9/10) | `ChannelIntegrationChannel.js` | The entity comment changed with the ACTIVE status; any change under `backend/ORM` redeploys every Lambda that uses the shared package. | Accepted: comment only, the deploy takes longer. |

## What already exists

- `channelDisplayState` (the D7 label function) gained the reason; the listings service, refresh and list routes reuse it.
- `loadFutureReservations` and the channel `actions` from #4132; nothing new in the provider client.
- The deterministic booking id from the Channex reservation id (booking import): makes a repeated import safe.
- The unique index on (channel, listing) from #4130: makes the ACTIVE row a once-per-pair write.

## Failure modes

| Path | Failure | Test | Handling | Visible to the host |
|---|---|---|---|---|
| row write | database down | yes | logged `CHANNEX_DISTRIBUTION_CHANNEL_ROW_FAILED`, answer unchanged | no; detection waits for the next load |
| row write | two loads at once | yes | loser returns false, not logged | no |
| import | Channex busy or channel unreadable | yes | logged `CHANNEX_EXISTING_BOOKINGS_IMPORT_FAILED`, no row, retried next load | no; bookings arrive later |
| import | Channex refuses | yes | row saved with `CHANNEX_IMPORT_REFUSED`, logged as `CHANNEX_EXISTING_BOOKINGS_IMPORT_REFUSED` | no; the team is alerted and re-runs it by hand |
| import | throws | yes | logged, retried next load | no |
| display | channel removed in Channex | yes | card from the row, Needs attention or Disconnected | yes |

Alarms added on Mon 7 Dec (CloudWatch console, same settings as the other Channex alarms, email through `channex-alerts`): `channex-bookings-import-refused` on `CHANNEX_EXISTING_BOOKINGS_IMPORT_REFUSED` (UnifiedMessaging) and `channex-channel-disconnect-failed` on `CHANNEX_CHANNEL_DISCONNECT_FAILED` (ChannelManagement). A temporary `..._IMPORT_FAILED` retries by itself and gets no alarm. Both are in the production runbook's alarm table.

## Not in scope

- The real Channex answers for the import (twice in a row, per Airbnb listing): Mon 7 Dec staging slot.
- The Vrbo card line ("existing Vrbo bookings are not imported"): Rakib's #4118.
