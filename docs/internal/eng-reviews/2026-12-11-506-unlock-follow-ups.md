# fix(distribution): follow-ups to the turn-off unlock (#506)

Pull request: #4262
Issue: #506
Related: #4238 (the unlock, merged)
Reviewed commit: `d78e6f5f3`
Result: no blocking findings

Review points from Enes and Karim on #4238. The first, second and fourth points are documentation; the third changes behaviour.

```
listing.channels[] ──▶ describePlatformCard
                         ├─ own note (needs attention / unknown / disconnecting) ─▶ that note
                         ├─ on + has channexChannelId ───────────────────────────▶ no note
                         └─ on + no channexChannelId ────────────────────────────▶ "We couldn't identify…"
PlatformCardsSection: turnOffEnabled = DISCONNECT_AVAILABLE && Boolean(channexChannelId) ─▶ switch locked
```

## What changed

1. **The unlock review said production runs the mock.** Production now has `REACT_APP_REAL_DISTRIBUTION=true`, so turn-off is live on domits.com after the next release. The diagram in `2026-12-09-506-unlock-turn-off.md` is fixed and the document has its `Pull request: #4238` line. The old reviews from before the flag was set describe their own time and are left as they are.
2. **A comment listed only four routes.** The comment above `USE_REAL_HOST_DISTRIBUTION_API` in `hostDistributionApi.js` now includes `disconnectChannel`. It also said "Unset (production, Jest)"; production sets the flag now, so it says "Unset (Jest)".
3. **A channel that is on but has no `channexChannelId` showed a locked switch with no text.** `describePlatformCard` now gives it the note "We couldn't identify this connection. Click Refresh to try again." It sits in `distributionStates.js` with the other notes, so `PlatformCard` and `PlatformCardsSection` did not change. The note only shows when the state has no note of its own: a channel that needs attention or is of unknown status keeps its own note (decided with the reviewer). A why-comment in the code says the section keeps the switch locked without an id.
4. **The unlock review said the old note "could never show".** For a channel without an id it could: the note "Turning off isn't available yet." showed there, with a wrong text. The sentence in the unlock review now says so.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (7/10) | `distributionStates.js` (`state.switchOn && !channel.channexChannelId`) and `PlatformCardsSection.js:165` (`Boolean(channelOf(platform.otaCode)?.channexChannelId)`) | The "no id" rule exists in two places. If one changes without the other, the switch could lock without a note, or a note could show on an unlocked switch. Both use the same truthiness today, and tests cover `undefined`, `null` and `""`. | Accepted. A shared helper for two one-line checks is not warranted yet. |
| P5 (6/10) | `distributionStates.js`, the new note | If the real backend omitted `channexChannelId` for all channels, every on switch would show the note. The contract in `hostDistributionApi.js` always includes it, and the real disconnect route needs it in its path, so the id is expected on real channels. | Not blocking. It is the case the note reports. |
| P5 (8/10) | `distributionStates.test.js`, helper `channel()` | The helper now includes a `channexChannelId`, because the old helper built channels the real backend does not send. | No change. |

## Failure modes

| Failure | Test | Handling | Visible |
|---|---|---|---|
| On channel with no id | Yes | Locked switch plus the note | A reason, where there was none |
| Empty-string or null id | Yes | Same | Same |
| Channel with its own note and no id | Yes | Own note kept, no new note | The own note |

## Tests

New in `distributionStates.test.js`: the note for `LIVE` and `SYNCING` without an id (undefined, null, empty string), no note with an id, no unidentified note for an off or disconnecting channel, and the own notes of `NEEDS_ATTENTION` and an unknown label kept. `PlatformCardsSection.test.js`: the no-id test now expects the note on screen next to the disabled switch.

Mutation checks, each reverted: note shown even with an id (4 tests failed), shown for an off switch too (1), no note at all (5), own notes overridden (3), an empty-string id counted as an id (2).

Distribution folder: 794 tests pass in 41 suites (786 before). Full web suite: `panoramaElitePagesPin` fails as in the baseline; `websiteEditorPageSiteProperties` failed under load and passes alone.

## Not in scope

- A shared helper for the "channel has an id" rule, see the P4 finding.
- `disconnectUnavailable` and the `available` parameter of `chooseDisconnectChannel`, which only tests reach (listed in the unlock review).
