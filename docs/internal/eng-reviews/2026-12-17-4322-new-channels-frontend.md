# feat(distribution): new platforms, Domits cards and marketplace cards (#4322)

Pull request: (number after opening)
Issue: #4322 (under #506); backend in #4329
Design: `docs/partner/integrations/channel_manager/channex/channex_new_channels_design.md` (approved by Enes 16 Dec; Domits and marketplace cards added 17 Dec)
Reviewed: each part before its commit (self-review: no second reviewer was run)
Result: no blocking findings

The Distribution tab gets the two Domits cards first, then Booking.com, Airbnb and Vrbo, the four new platforms
(Expedia, Agoda, Trip.com, Hopper Homes) and Google Vacation Rentals as "Not available yet", three tiles per row.
Each new platform has its connect checklist, notes and a step-by-step guide. The integration marketplace lists the
same seven new cards.

```
Distribution tab, selected listing
  ├─ not ready? ─▶ notice (as before)
  └─ tile grid, 3 per row
       ├─ Domits OTA Booking Channel   Live = listing published        else "Publish your listing" → Listings
       ├─ Domits Direct Bookings       Live = website PUBLISHED        else "Build your website" → Website
       │                               (Website feature call per listing; failed check = Status unknown)
       └─ only when ready: Booking.com, Airbnb, Vrbo, Expedia, Agoda, Trip.com, Hopper Homes, Google (locked)
```

## Commits

1. `feat(distribution): tiles for Expedia, Agoda, Trip.com, Hopper Homes and Google Vacation Rentals (#4322)`: tiles, logos, card table without Google
2. `feat(distribution): checklists, notes and guides for Expedia, Agoda, Trip.com and Hopper Homes (#4322)`: incl. 8 pictures from Channex's help articles
3. `feat(distribution): Domits OTA Booking Channel and Domits Direct Bookings cards, three tiles per row (#4322)`
4. `feat(marketplace): Domits channels, Expedia, Agoda, Trip.com, Hopper Homes and Google Vacation Rentals cards (#4322)`
5. `docs(channex): Domits and marketplace cards in the design note, frontend review record (#4322)`
6. `feat(distribution): Hopper Homes not available yet, the connect screen does not offer it (#4322)`

## Decisions

- Google Vacation Rentals: badge "Not available yet", switch off and disabled, no sentence, no guide, no row in the Sync status card's bookings table (Enes).
- Platform checklist lines name Channex, because the host picks it by that name on the platform, like the Booking.com line.
- Agoda and Hopper Homes: a connect note and a guide step to block existing bookings (no import in Channex); Hopper Homes also says prices are in US dollars, and its guide says to activate the existing channel when turning it on again.
- Domits cards: no switch; Live or Not live with a link; shown in every listing state; three tiles per row (Enes, Stefan liked the design at the stand-up).
- "Not live" for the Domits OTA card links to the Listings page, where Publish is (Enes).
- Hopper Homes: "Not available yet" on the Distribution page and "In development" in the marketplace, because the Channex connect screen does not offer it after the backend went live (checked by Enes, 17 Dec); its checklist and guide stay ready (Enes).
- Marketplace: Domits cards stay Available without Distribution access and go to Listings / Website; Google is In development and goes to Sales; the button keeps "Connect" (Enes).

## Findings

| Severity | Where | Note | Decision |
|---|---|---|---|
| P3 | `utils/connectGuides.js` | The new guides use shared `turnOnStep` / `ACTIVATE_STEP`, while the Booking.com, Airbnb and Vrbo guides still write those two steps out. | Accepted: the older guides stay as they are; the texts rarely change and the guide tests show a mismatch (Enes). |
| P3 | `hostintegrations/components/IntegrationCard.jsx:17` | Every card that does not go to Sales says "Connect", also the Domits cards, which are published or built rather than connected. | Accepted: "Connect" means "go to where this is set up"; no new texts in four languages (Enes). |
| P3 | `backend/.../utils/channexIframeUrl.js` | The live backend still asks the connect screen for `HPH`, which the screen ignores, so the list suggests Hopper Homes can be picked there. | Accepted: harmless, and ready if Channex adds Hopper Homes to the connect screen; a comment follows in a later backend change (Enes). |
| Appendix (4/10) | `hooks/useWebsiteCheck.js` | The mapping of a failed website request to "Status unknown" is only tested in the pure rules, not through the section. | Left: a small lookup table. |

## Tests

- Distribution folder: 867 tests pass. Marketplace: 90 tests pass.
- Whole web suite: only `website/tests/panoramaElitePagesPin.test.jsx` fails, also without these changes, and `websiteEditorPageSiteProperties.test.jsx` timed out once under load (passes alone, twice). Both belong to the Website feature.
- Checked in the browser (localhost, real backend): the tile order and 3 columns at 1440 px, 2 in a narrow window, the Direct Bookings card "Not live" with its link, and the seven marketplace cards with their status and link.

## Not in scope

- Google Vacation Rentals content sync and turning its switch on: January.
- Refreshing the website check with the Refresh button: the card says to reload the page instead.
- The whole Distribution tab in the chosen language: #4312, next.
- Real logos on the marketplace cards: the marketplace shows a category letter for every card.
