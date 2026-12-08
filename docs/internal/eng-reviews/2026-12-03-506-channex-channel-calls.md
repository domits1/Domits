# feat(channex): Channex calls to read a channel, take a listing off it, switch it off and import its bookings (#506)

Pull request: #4132
Issue: #506, #3582
Reviewed commit: staged diff on feat/506-channex-channel-calls (base acceptance at e9a94faf8)
Result: no blocking findings

Second of four pull requests for switching an OTA off for one listing (design note D5). Nothing calls these methods yet, so this one changes no behaviour. The worker step (PR 3) and the automatic booking import (PR after PR 4) call them.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | `providerClient.js` `loadFutureReservations` | No caller in this pull request or in the other three; CLAUDE.md asks to remove dead code. | Accepted (Enes, 3 Dec): it is tested, and its caller, the import when a channel first appears, follows on Fri 4 Dec. Said in the pull request text. |
| P3 (7/10) | `providerClient.js` `updateChannel` | Channex replaces the mapping set as a whole, so a mapping added between the worker's read and this write is lost. | Accepted in D5 (2 Dec): the worker reads right before it writes. Staging 7 Dec: the whole-list replace with `settings: null` worked; the single-mapping route was not needed. Results: `2026-12-07-506-channex-channel-codes.md`. |
| P4 (6/10) | `getChannel` | Builds its own failure object instead of `channelCallFailure`: a GET answer has no `errors` body to read. | Accepted: the shapes differ on purpose. |

## What already exists

- `postChannexPushRequest` and `getChannexWithTimeout`: the new calls reuse them, with a `method` option added for the PUT, instead of a new request helper.
- `pushAvailability`'s split between retryable (429, 5xx, timeout) and final failures: the new calls answer `{ success, retryable, errorCode }` the same way, so the worker can count attempts.

## Failure modes

| Call | Failure | Test | Handling | Visible |
|---|---|---|---|---|
| `getChannel` | timeout | yes | retryable `CHANNEX_CHANNEL_TIMEOUT` | worker retries; after 8 tries Needs attention |
| `updateChannel` | 422 (wrong body) | yes | not retryable | Needs attention at once |
| `deactivateChannel` | already inactive | staging 7 Dec: a second deactivate answers success and changes nothing | success | no |
| `loadFutureReservations` | 429 or 503 | yes | retryable | not yet called |
| all | network error | yes | retryable `…_REQUEST_FAILED` | as above |

## Not in scope

- Which mappings belong to a listing, and when to deactivate: the worker step, PR 3.
- Calling `loadFutureReservations` when a channel first appears: after PR 4.
