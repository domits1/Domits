# feat(distribution): turn-off follows the backend disconnect contract (#506)

Pull request: #4118
Issue: #506
Reviewed commits: a38ac34ff, 3967cbcb0, ec70dc741, ae38fca66 (one review per commit, on the staged diff)
Result: no blocking findings

## Context

#4007 built the turn-off flow against a mock. Enes sent the real disconnect contract: `POST /integrations/channex/host/listings/{propertyId}/channels/{channexChannelId}/disconnect`, answers `202 { channel }` (also on a second click) or `200` when Channex already had it off, errors decided by `errorCode`. The backend goes live on Tue 8 Dec. This change makes the frontend match it. The turn-off lock stays until Enes says it is live.

## Decision

- The real route and the mock answer the same way: a channel, not a listing. After either answer the hook reads the listing again (`refresh`), because the card only reads DISCONNECTED after about two minutes.
- The lock is explicit: `DISCONNECT_AVAILABLE` stays `!USE_REAL_HOST_DISTRIBUTION_API`. While it is false, `disconnectChannel` throws "Turning off isn't available yet." and neither the real route nor the mock can be called. Going live is that one line. The choice is a small exported function, `chooseDisconnectChannel`, so the state after the flip is tested before it happens.
- Errors are classified by `errorCode`, like `enableErrors.js`. An unknown code only asks the host to try again, and refreshes only on a server error.
- The Airbnb confirm no longer says "closed for new bookings", which is not true for Airbnb. It warns that the listing reopens with Airbnb's own prices and calendar and needs a ticked checkbox before Turn off works. Booking.com and Vrbo keep their text.
- Mock-only fields the contract does not have are gone (`channelId`, `status`, `lastErrorCode`, `disconnectedOutsideDomits`, the `DISCONNECT_IN_PROGRESS` and `DISCONNECT_FAILED` codes). `upcomingBookingCount` stays in the mock until Enes says whether to send it.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | `disconnectErrors.js`, header comment | Says `refresh`, entries say `reread`. | Accepted: it reuses the `listingErrors.js` answers, and the comment says so. |
| P4 (5/10) | `distributionStates.js`, DISCONNECTED note | Also shows on a card the host turned off inside Domits. | Accepted: the contract specifies the note for every DISCONNECTED card. Asked in the PR whether the wording should differ. |
| P4 (6/10) | `disconnectConfirm.js` | A NEEDS_ATTENTION channel switched off outside Domits now gets the standard confirm text. | Accepted: the contract has no field to tell them apart, and the DISCONNECTED note covers it. Asked in the PR. |
| P4 (5/10) | `DisconnectConfirmModal.js` | A disabled Turn off has no message of its own. | Accepted: the unticked checkbox sits directly above it. |

## Failure modes

| Failure | Test | Handling | What the host sees |
|---|---|---|---|
| Real route called before go-live | yes (`chooseDisconnectChannel`, switch test) | `disconnectUnavailable` throws, the switch is locked | "Turning off isn't available yet." |
| Refresh after a 202 fails | yes | existing refresh failure flag | "We couldn't refresh your connections." |
| Double click | yes (hook step lock, mock answers 202 again) | one request | the card says Disconnecting… |
| 503 try again | yes | no refresh, nothing changed | "Turning off didn't go through and nothing changed. Try again." |
| 503 not configured | yes | no refresh | "Turning off isn't available right now. Try again later or contact support." |
| 404 channel not found | yes | refresh | "This connection is no longer there. We refreshed your listing." |
| 409 not turned on | yes | refresh | "This listing isn't turned on, so there's nothing to turn off." |
| Unknown code, or a network error | yes | refresh only on a 5xx | "We couldn't turn this off. Try again." |
| Airbnb confirmed without the checkbox | yes | button disabled, no request | the checkbox is the reason |

## Mutation checks

Each applied, red, then reverted, per step: 11 for the API, hook and section, 4 more for the lock and its flip, 9 for the error classes, 6 for labels and notes, 11 for the confirm and modal. All were caught. One survived at first (the real-or-mock choice after the flip, unreachable while locked); extracting `chooseDisconnectChannel` made it testable and it is now caught.

## Update: merge with acceptance after #4126

- **Conflict resolution.** #4126 (the real `enableDistribution`) and this pull request both appended an export at the end of `hostDistributionRealApi.js` and its test. They do not depend on each other, so both stay, with all their tests. `hostDistributionApi.js` merged without a conflict: one `enableDistribution` real-or-mock switch, and the `DISCONNECT_AVAILABLE` lock and `chooseDisconnectChannel` as before. The lock is unchanged.
- **Real labels.** Enes confirmed that a channel can be DISCONNECTING (turn-off running) and NEEDS_ATTENTION (turn-off failed after retries). Nothing needed to change: `describePlatformCard` maps by `channel.label` alone, so a real channel and a mock channel read the same, and both labels already have tests. The RESPONSE SHAPES comment already lists both labels as part of the contract.
- **NEEDS_ATTENTION stays unlocked.** The switch is on and enabled, so the host can retry a failed turn-off. Locking it would leave a failed channel with no way out from the card.
- **Vrbo line.** "Existing Vrbo bookings are not imported; only new bookings come in." is a fact about the platform, so it sits on the Vrbo entry of `PLATFORMS` and `PlatformCard` renders it as its own line. It is not in `state.note`, because that slot holds the state's text (Disconnected, Needs attention, Disconnecting, Status unknown, the unavailable note) and the platform line would replace it or be replaced by it. It shows in every state, because it is true whether or not the host has connected.
- **Mutation checks, each red then reverted:** the note dropped from Vrbo, the note added to Airbnb, the platform note replacing the state note, and `PlatformCardsSection` passing only `otaCode` and `name`. All were caught.

## Not in scope

- Flipping `DISCONNECT_AVAILABLE`: a one-line follow-up once Enes says the backend is live.
- Switching the real turn-on (`enableDistribution`): done in #4126.
- Dropping `upcomingBookingCount`: waits for Enes.
- Whether a NEEDS_ATTENTION or DISCONNECTED channel can be switched from the card: waits for Enes.
