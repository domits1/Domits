# fix(distribution): show Untitled listing for a listing without a real title and drop the Per-channel toggles card

Pull request: #<number>
Issue: #506
Reviewed commit: <short hash>
Result: no blocking findings

Covers Enes's follow-up points 1 and 2. Point 3 (the off switch in real mode) is a separate pull request on top of #4007 and extends this file.

## Why

- **Untitled listing.** A draft listing can have the title ".", and the Property dropdown showed it as ".". `listing.title || listing.propertyId` only catches a missing or empty title. `describeListingTitle` (`utils/listingTitle.js`) trims the title and accepts it only if it holds a letter or a digit (`\p{L}`, `\p{N}`, so "Café 2" and "Ж" count), otherwise it returns "Untitled listing". A title that is not a string counts as missing.
- **The property id is no longer the fallback.** An id is not a name a host can read, and Enes asked for the fixed text.
- **Per-channel toggles card removed.** The per-channel switches exist in the platform cards, so a "Coming soon" card for them is wrong. The other two cards stay because those features do not exist.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | PlatformCardsSection.js:89 | Several untitled listings all read "Untitled listing", so the host cannot tell them apart in the dropdown. | Accepted: the text is what Enes asked for. Open question in the pull request: number the duplicates. |
| P4 (7/10) | hooks/useMappedProperties.js:18 | The account-level picker still uses `title \|\| id`, so it would show "." too. | Not changed: legacy account-level view, hidden while the host distribution preview is on. |

## Tests and mutation checks

| Change | Test | Mutation that made it fail |
|---|---|---|
| Rule for what counts as a title | `utils/listingTitle.test.js` (10 untitled inputs, 6 kept titles) | regex `/[\p{L}\p{N}]/u` replaced by `/\S/`: 4 failures |
| Dropdown uses the rule | `PlatformCardsSection.test.js`, option labels | back to `listing.title \|\| listing.propertyId`: 1 failure |
| Card removed, the others stay | `HostChannelDistribution.test.js` | entry added back: 1 failure |

Full web suite: only `panoramaElitePagesPin.test.jsx` (4 snapshots) fails, as on the base branch.

## Not in scope

- Numbering duplicate untitled labels: needs a decision from Enes.
- The `useMappedProperties` fallback: legacy view.
- The off switch in real mode: separate pull request, after the real host routes are merged.
