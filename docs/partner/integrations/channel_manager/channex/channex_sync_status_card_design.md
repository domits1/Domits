# Sync status card on the Distribution tab (#2869, host view)

Status: approved by Enes, 15 Dec 2026.
Picture: Enes's Figma file (Sync status card, three states); not stored in the repo.

## Why

A host who turned on Booking.com, Airbnb or Vrbo cannot see today whether Domits is keeping those platforms
up to date. The placeholder "Sync status – Coming soon" sits on the tab. The card answers three questions for the
listing chosen in the picker: is everything sent, are bookings coming in, and is there anything I must fix.

It closes #2580 for one listing (not the all-listings table, that stays #2578) and the checklist criterion of #3953.

## Goals, non-goals, anti-goals

- Goal: one card per selected listing, read-only, with a status pill, last sent time, changes waiting, upcoming
  bookings, bookings per platform, problems in plain language with a fix link, and checks for a platform connected
  in the last 7 days.
- Non-goal: per-platform delivery proof. Domits sends to its channel manager, which passes changes on; Domits never
  sees that last step. All-listings view (#2578). Retrying a failed change from the card.
- Anti-goal: a card that says "All in sync" while a change failed, or shows a green tick Domits cannot back up.
  Host-facing text never names the channel manager company.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Add a `syncStatus` block to each connected listing in the response the tab already loads and refreshes | No new route, so no API Gateway work; about four small reads per connected listing |
| B | New route `GET …/listings/{id}/sync-status` | Clean separation, but a new API Gateway resource, CORS and deploy for one card |
| C | Build it in the browser from the Health endpoint | Health is admin-only and covers all listings; wrong boundary |

## The response (added to each listing whose distribution status is READY)

```js
syncStatus: {
  state: "IN_SYNC" | "SENDING" | "NEEDS_ATTENTION",
  lastSentAt: 1734269520000 | null,       // null = nothing sent in the last 30 days
  waitingCount: 0,
  upcomingBookingCount: 3,
  platforms: [{ otaCode: "BookingCom", upcomingBookingCount: 2, lastReceivedAt: 1733990400000 | null }],
  problems: [{ changeTypes: ["availability", "rates"],   // one save can change several
               dateFrom: 20270103, dateTo: 20270105,
               kind: "NOT_ACCEPTED" | "NOT_SENT", at: 1734269520000,
               otaCode: "BookingCom" | null }],                // named only by the rule under Host-facing text
  problemCount: 7,                                         // all problems; at most 5 are in the list
  postConnect: [{ otaCode: "Airbnb", connectedAt: 1734096000000,
                  pricesSent: "DONE" | "SENDING" | "FAILED", availabilitySent: "DONE" | "SENDING" | "FAILED",
                  bookingsImported: "DONE" | "REFUSED" | "ADD_YOURSELF" }]
}
```

When any read fails, `syncStatus` is left out and `syncStatusUnavailable: true` is set, the same pattern as
`channelsUnavailable`. The card then says: "We couldn't load the sync status. Use Refresh to try again."
The reason is logged as `CHANNEX_DISTRIBUTION_SYNC_STATUS_UNAVAILABLE`.

## Where each field comes from

```
listing (READY) ──▶ outbox table (channex ARI outbox, this listing)
                     ├─ newest PROCESSED updatedAt ────────────▶ lastSentAt
                     ├─ count PENDING + PROCESSING ────────────▶ waitingCount
                     ├─ FAILED in last 7 days, not superseded ─▶ problems
                     └─ newest FULL_SYNC row per change type ──▶ postConnect prices / availability
                 ──▶ booking table (this listing, grouped by booking_source)
                     ├─ upcoming active bookings ──────────────▶ upcomingBookingCount (per platform and total)
                     └─ newest createdat (any status) ─────────▶ lastReceivedAt
                 ──▶ channel rows (Domits' own, per platform)
                     └─ createdAt ≤ 7 days, lastErrorCode ─────▶ postConnect, bookingsImported
                 ──▶ channels already on the response (Live / Syncing… / Needs attention per platform)
```

| Field | Rule |
|---|---|
| `lastSentAt` | Newest `updatedAt` of a PROCESSED outbox row of the listing. Processed rows are deleted after 30 days, so `null` shows "No changes in the last 30 days". |
| `waitingCount` | Outbox rows of the listing in PENDING or PROCESSING. Replaces the yes/no `hasWaitingRows` read, which the platform cards keep using through `waitingCount > 0`. |
| `upcomingBookingCount` | The existing count (active status, departure after now), summed over platforms. Only Booking.com, Airbnb and Vrbo bookings count; direct Domits bookings are not on this card. |
| `platforms` | The existing upcoming-bookings query gets one more column: newest `createdat` per `booking_source`, over all statuses. Mapped to the platform with the existing source names (`bookingActivityByOta`, renamed from `upcomingBookingCountsByOta`). A platform that is not Live shows "Not connected". |
| `problems` | FAILED outbox rows of the last 7 days (failed rows are kept 90 days). A failure is dropped when a later PROCESSED row of the same change type covers its dates, so a fixed price does not keep the card red. At most 5 shown, newest first. |
| `problems.kind` | `NOT_ACCEPTED` when the reason starts with `CHANNEX_WARNING` or is a rejected call (4xx other than 401/403): the host can fix the value. Everything else (`MAX_ATTEMPTS_EXCEEDED`, 401/403, `CHANNEX_NOTHING_SENT`, `CHANNEX_SYNC_FAILED`) is `NOT_SENT`: a Domits-side problem, already paged to the team by the existing alarm. |
| `postConnect` | Platforms whose Domits channel row is ACTIVE and was created in the last 7 days. |
| `pricesSent` / `availabilitySent` | The newest FULL_SYNC outbox row for `rates` (and `restrictions`) / `availability`, queued when the host turned the listing on. PROCESSED or already cleaned up = DONE (turn-on queues them in the same transaction that makes the listing READY); PENDING or PROCESSING = SENDING; FAILED = FAILED. The platform itself gets them from the channel manager when it is switched on, so DONE plus the platform card being Live is what the tick means. |
| `bookingsImported` | Channel row saved without `CHANNEX_IMPORT_REFUSED` = DONE; with it = REFUSED. Vrbo = ADD_YOURSELF ("Add your existing Vrbo bookings yourself"). |

### Status pill

```
any problem ───────────────────────▶ NEEDS_ATTENTION  "Needs attention"  (red, chdist-badge--error)
else waitingCount > 0 ─────────────▶ SENDING          "Sending changes…" (yellow, chdist-badge--pending)
else ──────────────────────────────▶ IN_SYNC          "All in sync"      (green, chdist-badge--success)
```

Same badge classes as the platform cards. A platform card in "Needs attention" (switched off outside Domits, or a
failed switch-off) already explains itself on its own card, so it does not change this pill.

## Host-facing text

| Case | Text | Link |
|---|---|---|
| NOT_ACCEPTED, rates or restrictions | "Prices for 3–5 Jan were not accepted by Booking.com." (the only Live platform, connected before the failure) or "…by your platforms." (otherwise) | "Check the price in Calendar and Pricing →" `/hostdashboard/calendar-pricing` |
| NOT_ACCEPTED, availability | "Availability for 3–5 Jan was not accepted by Booking.com." / "…by your platforms." (same rule) | "Check these dates in Calendar and Pricing →" |
| NOT_SENT, any | "Changes for 3–5 Jan could not be sent yet. Our team has been notified; you don't need to do anything." | none |

A change is sent for the listing, not per platform: the channel manager passes it to every platform that is on. So the platform is named only when it is the only Live platform for the listing and its channel row was created before the failure; otherwise the text says "your platforms", because Domits cannot tell which one refused. No company behind Domits is named. Dates use the host's browser locale; times are "Today, 14:32", "Yesterday, 09:10"
or "12 Dec".

## Accessibility (WCAG 2.2 AA)

- Colours only from the tab's tokens; every text is at least 4.5:1 on its background (checked 15 Dec).
- The pill always has text; colour is never the only signal. Check marks have text next to them.
- The bookings per platform table is a real `<table>` with `<th scope="col">`.
- After Refresh, the new pill text is announced through an `<output>` (polite live region), like the existing
  loading messages.
- The fix link is a normal link: reachable with Tab, visible focus ring, text says where it goes.
- "Needs attention (1)" is a heading level below "Sync status", so screen-reader users can jump to it.

## Failure modes

| What fails | Handling | What the host sees |
|---|---|---|
| Outbox or booking read throws | Caught per listing, logged, `syncStatusUnavailable` | "We couldn't load the sync status. Use Refresh to try again." The platform cards still load. |
| The summary read (`syncSummary`) throws | Same as today's waiting-rows read: `channelsUnavailable` and `syncStatusUnavailable` | The platform cards show their unavailable message. Without the waiting count a card could say Live while changes are still on the way. |
| Processed rows already cleaned up | `lastSentAt: null` | "No changes in the last 30 days" |
| A failure later fixed by a new save | Superseded rule drops it | Pill goes back to green |
| Many failed rows | Capped at 5 in the list, count in the heading | "Needs attention (12)", 5 shown |
| Listing not READY | No `syncStatus` | Card not shown; the tab's existing turn-on flow is |

## Tests (backend, test-first)

- Pure rules (`listingSyncStatus.js`): pill order; superseded failure dropped; reason → kind; FULL_SYNC row → DONE /
  SENDING / FAILED, missing row → DONE; post-connect only within 7 days; Vrbo → ADD_YOURSELF; a problem names the platform only when it is the only Live one and was connected before the failure.
- Service: READY listing gets `syncStatus`; a throwing read gives `syncStatusUnavailable` and still returns channels;
  not-READY listing gets none.
- Repository SQL shape for the two new reads (as the existing repository tests do).
- Frontend (Rakib): the three pill states, problems list with links, unavailable message, table headers.

## Left to the builder

File names, the exact SQL, the date formatting helper, and the card's CSS within the existing tokens.

## Not in scope

- Per-platform delivery proof: not visible to Domits.
- All-listings sync table: #2578.
- A retry button for failed changes: the outbox already retries 8 times; a host retry would hide the alarm.
