# fix: keep the linked rooms visible when SiteMinder does not answer #603

Pull request: not opened yet
Issue: #603
Reviewed commit: e54ae1379
Result: no blocking findings. One small finding fixed, two accepted.

## What changed

```
GET /integrations/siteminder/hotels, per hotel
   links from our database ─┐
                            ├▶ SiteMinder answered? ── yes ─▶ all rooms + linked rooms SiteMinder no longer has (inSiteMinder: false)
   rooms from SiteMinder ───┘                        └─ no ──▶ roomsError + the linked rooms (inSiteMinder: true)
```

Before this change, a hotel that SiteMinder did not answer for came back without rooms, also when villas were linked to it. The host did not see those links, and the connect screen offered a linked villa as free for another hotel. elcoleta asked for this in the review of #4303.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | docs/siteminder-pmsxchange.md `A hotel without room rates has no rooms and no error.` | Not true when villas are still linked: those rooms are listed with `inSiteMinder: false`. | Fixed: the sentence names them now. |
| P3 (7/10) | siteMinderHotelOverview.js `inSiteMinder: !siteMinderAnswered,` | During an outage `inSiteMinder` is `true` while we did not check it. | Accepted: `false` means SiteMinder answered without the room, and the screen then tells the host that the room is gone. `null` for "unknown" would need a change in the screen (#4315) for the same result. `roomsError` already says the answer is missing. The docs describe it. |
| P3 (6/10) | siteMinderHotelOverview.js `linkedOnly` | A room that was removed in SiteMinder looks normal while SiteMinder is down. | Accepted: the warning comes back with the next answer, and the message "SiteMinder did not answer" is shown above it. |

## Failure modes

| Code path | Realistic failure | Test | Handling | What the host sees |
|---|---|---|---|---|
| GET hotels | SiteMinder is down, villas are linked | yes | `roomsError` and the linked rooms | "SiteMinder did not answer" and the links |
| GET hotels | SiteMinder is down, nothing is linked | yes | `roomsError`, no rooms | "SiteMinder did not answer" with Try again |
| GET hotels | SiteMinder is down, a link was switched off | yes | only active links are listed | the old link is not shown |
| GET hotels | The database fails | yes | the error surfaces, it is not called a SiteMinder problem | "could not be loaded" |

## What already exists

- The links were already read for every hotel, so there is no extra query.
- The screen of #4315 needs no change. I checked its page with this answer: the link is shown under the message, there is no "room is gone" warning, and the linked villa is not offered for another hotel.

## Not in scope

- Showing the free rooms during an outage. They only come from SiteMinder, and a link needs SiteMinder anyway.

## Tests

The new test failed first, without the linked room. The backend suite ran before the commit: 10390 passed and 27 failed, in the same 7 files that also fail on my machine without this change.
