# feat(distribution): unlock turning a channel off on the real Distribution tab (#506)

Pull request: #4238
Issue: #506
Reviewed commit: staged diff on acceptance (5 files)
Result: see the findings table

The backend (Enes) confirmed the real turn-off route works live. The frontend kept it locked behind `DISCONNECT_AVAILABLE`, so a host with `REACT_APP_REAL_DISTRIBUTION=true` saw a locked switch and "Turning off isn't available yet."

```
REACT_APP_REAL_DISTRIBUTION=true  ─▶ disconnectChannel = real route   (changed, was rejected; production sets it, so turn-off is live on domits.com after the next release)
unset (Jest, local)               ─▶ disconnectChannel = mock         (as before)
```

## What changed

- `DISCONNECT_AVAILABLE` is `true`. `chooseDisconnectChannel` already picks the real route or the mock from `REACT_APP_REAL_DISTRIBUTION`, so no new branching.
- `PlatformCard` no longer has the "Turning off isn't available yet." note or its fallback. With the flag on it showed only for a channel without a `channexChannelId`, and there its text was wrong, because turning off is available. A later change adds a note for that case (`2026-12-11-506-unlock-follow-ups.md`).
- `turnOffEnabled` and the switch lock stay: `PlatformCardsSection` passes `DISCONNECT_AVAILABLE && Boolean(channexChannelId)`, so a channel without a `channexChannelId` still cannot be turned off. That card now shows no note while locked.
- The stale comments about the lock were deleted, not replaced (team rule: no comments in code). This document is the reason.

## Tests

- Switch test: the flag is `true` with the variable unset and with `"true"`. With `"true"`, `disconnectChannel` calls the real route (`POST .../channels/{id}/disconnect`) and never the mock timer. With the variable unset it is still the mock and never reaches the network.
- `PlatformCard`: a locked switch that is on shows no note.
- `PlatformCardsSection`: the "real routes lock" test was deleted because the behaviour no longer exists. The no-id test stays and also asserts the note is absent.

## Mutation checks

| Mutation | Result |
|---|---|
| `DISCONNECT_AVAILABLE = !USE_REAL_HOST_DISTRIBUTION_API` put back | 2 tests fail in `services/`; reverted |
| Note constant and its fallback put back | 2 tests fail in `PlatformCard.test.js`; reverted |

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| none blocking | | | |

## Not in scope / possible later cleanup

- `disconnectUnavailable` and the `available` parameter of `chooseDisconnectChannel` are now only reachable from tests (`available: false`). Kept as they are; removing them is a later cleanup.
- `PlatformCardsSection.js`, `HostChannelDistribution.js`, `distributionStates.js`, `ConnectChecklistModal`, `connectChecklist.js`, `REACT_APP_REAL_DISTRIBUTION` and `MOCK_HOST_DISTRIBUTION_ENABLED` are untouched (a polish PR is open on the same tab).
