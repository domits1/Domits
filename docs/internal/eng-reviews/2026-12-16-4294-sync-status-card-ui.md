# feat(distribution): Sync status card on the Distribution tab (#4294)

Pull request: #<fill in after opening>
Issue: #4294 (under #2869)
Design: `docs/partner/integrations/channel_manager/channex/channex_sync_status_card_design.md` (approved by Enes 15 Dec); backend in #4307
Reviewed: before the commit (self-review: no second reviewer was run)
Result: no blocking findings

The "Sync status – Coming soon" placeholder under the platform tiles becomes the real card for the listing in the
picker. It reads the `syncStatus` block that #4307 adds to each READY listing, and shows nothing while that block
is missing, so this PR can merge before or after the backend.

```
PlatformCardsSection (selected listing)
  └─ SyncStatusCard
       ├─ no syncStatus and no syncStatusUnavailable ─▶ nothing (not READY, or backend not deployed yet)
       ├─ syncStatusUnavailable ─▶ "We couldn't load the sync status. Use Refresh to try again." (role=alert)
       └─ syncStatus
            ├─ header: "Sync status" + pill in an <output> (All in sync / Sending changes… / Needs attention)
            ├─ figures (<dl>): last sent · changes waiting · upcoming bookings
            ├─ <table> bookings per platform (all three platforms; "Not connected" when off)
            ├─ Needs attention (n): up to 5 problems with the Calendar and Pricing link, "And N more…"
            └─ connected this week: prices / availability / existing bookings checks
```

## Decisions

- Texts and date formats live in `utils/syncStatusCard.js`, the markup in `SyncStatusCard.js`, the same split as `distributionStates.js` and `PlatformCard.js`.
- Dates are English ("Today, 14:32", "12 Dec", "3–5 Jan"), like every other text on the tab. The design note said browser locale; a Dutch browser would put "12 dec." inside an English sentence (Enes). Follow-up issue: the whole Distribution tab follows the language chosen in the navigation.
- A refused or failed price and availability save is told as prices: that is what the host fixes first.
- Texts the design note left open (my calls, accepted by Enes): refused booking import says "Existing bookings not imported yet. Our team has been notified."; more than five problems says "And N more. Fix these first; the list updates after Refresh."
- Check icons are drawn by the stylesheet (`::before`, with empty alt text), so the words alone carry the meaning for screen readers.
- The mock listings in `hostDistributionApi.js` carry example sync statuses. They only feed the tests: with `REACT_APP_REAL_DISTRIBUTION=false` the tab shows the account view, not the platform cards.

## Accessibility (WCAG 2.2 AA)

- Colours only from the tab's tokens; the new muted text is `#555` (7.5:1 on white); the pill always has text.
- Real `<table>` with `<caption>` and `<th scope="col">`; the figures are a `<dl>`.
- The pill sits in an `<output>`, so its new text is announced after Refresh.
- "Needs attention (n)" is a heading under "Sync status"; the fix link is a normal link with a visible focus ring.
- Each connected-platform check list is labelled by its "Airbnb, connected 2 days ago" line.

## Findings

| Severity | Where | Note | Decision |
|---|---|---|---|
| P3 | `SyncStatusCard.js` `Problems` | The list key (`at-dateFrom-kind`) could repeat for two problems from one save time. | Fixed: the key adds the change types. |
| P3 | `utils/syncStatusCard.js` | English dates instead of the browser locale from the design note. | Kept English (Enes); follow-up issue for the whole tab. |

## Not in scope

- Translating the Distribution tab: follow-up issue.
- Seeing the card on localhost before #4307 is deployed: the tab only shows the platform cards with the real API.

## Failure modes

| Path | Realistic failure | Test | Handling | Host sees |
|---|---|---|---|---|
| backend not deployed yet | no `syncStatus` | yes | card not rendered | the tab as before, without the placeholder |
| a sync read failed | `syncStatusUnavailable` | yes | alert text | "We couldn't load the sync status. Use Refresh to try again." |
| more than 5 problems | list capped by the backend | yes | count in heading + "And N more" | the five newest |

## Verification

- Card 11 tests and rules 16 tests; the card tests and the wiring went red first.
- Distribution folder: 43 suites, 821 tests pass.
- The real component and stylesheet rendered with the example data and checked by Enes (15 Dec).
