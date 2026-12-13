# feat(distribution): show why a channel needs attention (#506)

Pull request: #4154
Issue: #506
Reviewed commits: `34fb4868b`
Result: no blocking findings

This work builds on the disconnect contract (#4118, `feature/506-distribution-disconnect-contract`) and is meant to be opened after that pull request is merged.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | `frontend/web/src/features/hostdashboard/hostchanneldistribution/utils/distributionStates.js:83` | A comment said the reason is always null until the backend sends it. It described a moment in time and went stale once the backend field went live (see below). The fallback does not depend on it. | Fixed before the commit: the comment is removed and the reason is recorded here. |
| P4 (5/10) | `frontend/web/src/features/hostdashboard/hostchanneldistribution/services/hostDistributionApi.js:127-130` | The mock gives the Vrbo channel `DISCONNECTED_OUTSIDE_DOMITS` while its switch still reads on, so the preview shows the open question below. | Not changed. It is the deferred issue, listed in the pull request description. |

## Decisions

- **Reason lookup is a `Map`.** A reason such as `"constructor"`, or an array that coerces to a key, must not find a function on a prototype. `Object.hasOwn` would still match `["DISCONNECT_FAILED"]` because it coerces the key to a string; `Map.get` does not. The label lookup keeps `Object.hasOwn`, unchanged.
- **Generic sentence is the fallback.** The backend field is live, but a missing, null, unknown or malformed reason (an older response, a new reason this build does not know) still keeps the generic sentence.
- **The reason is read only for NEEDS_ATTENTION.** The contract sets it only with that label, so a reason on any other label is ignored.
- **The mock channel helper defaults `attentionReason` to `null`.** The contract test requires every mock channel to carry the same keys, and the contract says the field is null otherwise.
- **The outside switch-off text says only what is known.** Review (Enes, Karim): "You switched this off on [site]" claims more than the backend knows, which is that the channel is inactive in Channex. The note is now "This was switched off outside Domits. Close your dates on [site] yourself." The generic and failed-turn-off sentences are unchanged.
- **The mock clears the reason when a channel leaves NEEDS_ATTENTION.** The contract sets `attentionReason` only with NEEDS_ATTENTION. Disconnecting the Harbour Studio Vrbo channel in the mock used to end as DISCONNECTED with the reason still set; it is now null, and a test covers it.
- **No comments above the reason lookup.** Team rule: no comments in code. The reason for `Map` is the first decision in this list.

## Not in scope

- **Confirm text for NEEDS_ATTENTION + DISCONNECTED_OUTSIDE_DOMITS.** Context: the card's switch is on, so turning it off opens the normal "Turn off" confirm, whose text says the listing "will be closed for new bookings"; the Airbnb version also requires the snooze checkbox. The channel is already off in Channex, and the backend answers a repeat disconnect with 200 DISCONNECTED, so nothing breaks; the text is misleading. Options weighed: a different switch state or a "Reconnect" action, or skipping the confirm for this state. Choice: neither here, because both change flow behaviour and need a decision from the backend side. Consequence accepted: the host sees misleading confirm text until that is decided.
- **The DISCONNECTED note is removed.** Backend review (Enes) confirmed `channel.attentionReason` is live: a channel switched off in Channex now arrives as NEEDS_ATTENTION + DISCONNECTED_OUTSIDE_DOMITS, whose note says "This was switched off outside Domits. Close your dates on [site] yourself." DISCONNECTED therefore only means Domits turned it off itself, so that card has no note (`note: null`) and the old "If you switched this off outside Domits" sentence would be wrong there.

## What already exists

- The label lookup pattern in `describePlatformCard` is reused. The existing generic NEEDS_ATTENTION sentence is the fallback.

## Failure modes

| Failure | Test | Handling | What the host sees |
|---|---|---|---|
| `attentionReason` missing or null | `distributionStates.test.js` ("falls back to the generic sentence") | Generic sentence | "Something needs your attention on [site]." |
| Unknown, prototype-key, array or object reason | same test, `"constructor"`, `["DISCONNECT_FAILED"]`, `{}` | Generic sentence | Same |
| Reason on a label other than NEEDS_ATTENTION | "a reason on a label other than NEEDS_ATTENTION is ignored" | Ignored | The label's own note (Disconnecting and Unknown keep theirs, the others have none); the reason is ignored |

No critical gaps.

## Mutation checks

Each rule was broken, a test failed, and the change was reverted: the outside-Domits wording, the failed-turn-off wording, a coercing lookup, a plain-object lookup, the label gate, the reason being ignored, the generic wording, and the DISCONNECTED note (put back, a test failed, reverted).

## Data flow

```
channel.label --hasOwn--> CHANNEL_STATES --NEEDS_ATTENTION--> ATTENTION_NOTES.get(attentionReason)
                                                              |- hit  -> specific note
                                                              '- miss -> generic note
```
