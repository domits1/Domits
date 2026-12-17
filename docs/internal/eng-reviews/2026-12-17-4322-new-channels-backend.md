# feat(channex): Expedia, Agoda, Trip.com and Hopper Homes in the backend (#4322)

Pull request: (number after opening)
Issue: #4322 (under #506)
Design: `docs/partner/integrations/channel_manager/channex/channex_new_channels_design.md` (approved by Enes 16 Dec)
Reviewed: the design note and each part before its commit (self-review: no second reviewer was run)
Result: no blocking findings

The backend now knows four more platforms. The Channex connect screen offers them, the channel list turns their
Channex codes into the platform codes the Distribution tab uses, their bookings count on the Sync status card, and
the card tells the host to add existing Agoda and Hopper Homes bookings themselves. The tiles, popups and guides
follow in the frontend PR; both PRs are merged and released to main on the same day.

```
host turns a platform on ─▶ Channex screen (channels=BDC,ABB,VRB,EXP,AGO,CTP,HPH)
Channex channel list ─▶ OTA_CODE_BY_CHANNEX_CODE ─▶ Expedia | Agoda | TripCom | HopperHomes
                        unknown code ─▶ dropped, CHANNEX_UNKNOWN_CHANNEL_CODE logged
booking_source ─▶ OTA_CODE_BY_SOURCE ─▶ bookings per platform on the Sync status card
just connected ─▶ PLATFORMS_WITHOUT_BOOKING_IMPORT (Vrbo, Agoda, HopperHomes) ─▶ "Add yourself"
```

## Commits

1. `docs(channex): design note for Expedia, Agoda, Trip.com, Hopper Homes and Google Vacation Rentals (#4322)`
2. `feat(channex): offer Expedia, Agoda, Trip.com and Hopper Homes in the connect screen (#4322)`
3. `feat(channex): count bookings of the new platforms and ask hosts to add Agoda and Hopper Homes bookings (#4322)`
4. `docs(channex): review record for the new platforms backend (#4322)`
5. `refactor(channex): group the platform lists per platform with plain comments (#4322)`: no behaviour change

## Decisions

- Approach: add the platforms to each list that already names Booking.com, Airbnb and Vrbo (design note).
- Tripadvisor is left out: it stopped vacation rental bookings on 1 Nov 2024 and shows Vrbo listings (Enes, Stefan informed).
- Google Vacation Rentals (GHA) is not offered in the connect screen: its tile cannot be turned on yet.
- Codes from the Channex docs: adapter codes `Expedia`, `Agoda`, `CTrip`, `HopperHomes` (channel API examples); short codes `EXP`, `AGO`, `CTP`, `HPH` (channel codes). Hopper (`HOP`) is Hopper's hotel channel and stays unknown.
- Agoda and Hopper Homes adapters declare no actions, so existing bookings are not imported; Expedia and Trip.com import with `load_future_reservations`.
- Disconnect only deactivates a channel, never deletes it, which is what Hopper Homes requires.

## Findings

| Severity | Where | Note | Decision |
|---|---|---|---|
| P3 | design note | Hopper Homes' adapter code looked missing from the docs. | Found in the Channex channel API example (`HopperHomes`); open point removed (Enes). |
| P3 | design note, Hopper Homes guide | A host who turns Hopper Homes on again and clicks Create instead of Activate gets stuck: Hopper does not reconnect an old account. | Guide step added: activate the existing channel, do not create a new one (Enes). |
| P2 | `channexIframeUrl.js` `SUPPORTED_CHANNELS` | Backend changes are live for www.domits.com as soon as they merge into acceptance, the tiles only with the release to main. In between, a host could connect a new platform that has no tile, so it cannot be seen or turned off. | Backend PR, frontend PR and the release to main happen on the same day (Enes). |
| P3 | `listingSyncStatus.js` `PLATFORMS_WITHOUT_BOOKING_IMPORT` | A fixed list next to the import service, which reads Channex's actions live. If Channex removed the import for a platform, the card would still say Imported. | Accepted: the list matches the Channex docs and the frontend's connect notes; a change is one line (Enes). |

## Tests

- Channel codes: each new adapter and short code maps to its platform; `Hopper` is dropped and logged (`channexProviderClient.listChannels.test.js`).
- Connect screen: the filter is `BDC,ABB,VRB,EXP,AGO,CTP,HPH` (`channexProviderClient.oneTimeToken.test.js`).
- Booking sources: the new spellings count for their platform (`upcomingOtaBookings.test.js`).
- Add yourself: Agoda and Hopper Homes; Expedia and Trip.com follow the import result (`listingSyncStatus.test.js`).
- Each set was red without the change and green with it. Whole backend suite: only the 13 known baseline failures.

## Not in scope

- The tiles, connect popups, guides and grid: the frontend PR.
- Google Vacation Rentals content sync: January.
- Deriving "Add yourself" from the import result instead of a list: only needed if Channex changes what a platform supports.
- An alarm on `CHANNEX_UNKNOWN_CHANNEL_CODE`: the codes are confirmed in the docs.
