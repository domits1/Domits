# fix(channex): switching off a channel that is already off outside Domits clears its card (#506)

Pull request: (number after opening)
Issue: #506
Reviewed commit: fix/506-acknowledge-outside-disconnect, staged diff (base acceptance after #4152)
Result: no blocking findings

Found in the review of Rakib's #4154 on 7 Dec. Since #4152 a channel switched off or deleted in Channex itself shows Needs attention (`DISCONNECTED_OUTSIDE_DOMITS`) from its ACTIVE row. When the host then switched it off in Domits, the route answered `200 DISCONNECTED` without touching the row (inactive channel), or `404` (channel deleted in Channex), so the card kept asking for attention for good. Hosts cannot reach the switch yet (`DISCONNECT_AVAILABLE` is false on the real API), but turn-off goes live with the Wed 9 Dec milestone.

```
POST …/channels/{channelId}/disconnect, after the listing and live-mapping checks:
  row for (channel, this listing) DISCONNECTING           ─▶ 202 DISCONNECTING (the worker finishes it)
  channel inactive in Channex, or gone with a row          ─▶ ACTIVE/ERROR row closed as DISCONNECTED ─▶ 200 DISCONNECTED
  channel gone, no row                                     ─▶ 404 DISTRIBUTION_CHANNEL_NOT_FOUND (as before)
  channel active                                           ─▶ startDisconnect ─▶ 202 DISCONNECTING (as before)
```

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10), review of #4154 | `channexChannelDisconnectService.js`, `requestDisconnect` | An outside switch-off stayed on Needs attention after the host switched it off in Domits (200 without a write, or 404 for a deleted channel). | Fixed: the row for this channel and this listing is closed through `acknowledgeDisconnected`, which only moves an ACTIVE or ERROR row. Tested for inactive, deleted, failed and running cases. |
| P3 (8/10) | the gone-channel path | The channel id comes from the browser; a 200 for a channel not on the listing could close another host's row. | Not possible: the row is read by channel and this host's own listing, after the ownership check; without such a row it stays 404. Tested. |

## What already exists

- `findByChannelAndListing` and the listing ownership check: reused, so the new path is scoped the same way as the switch-off.
- The Disconnected card's line "close your dates on [OTA] yourself" (D7) covers a switch-off made outside Domits.

## Failure modes

| Path | Failure | Test | Handling | Visible to the host |
|---|---|---|---|---|
| close row | database down | no (as the other writes here) | thrown, 500 | the frontend's generic error; trying again works |
| close row | worker started meanwhile | yes (status filter) | row left DISCONNECTING | Disconnecting |

## Not in scope

- Rakib's card texts for the reasons: #4154.
