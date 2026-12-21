# New platforms on the Distribution tab: Expedia, Agoda, Trip.com, Hopper Homes, Google Vacation Rentals (#4322)

## Why

A host can connect Booking.com, Airbnb and Vrbo today. Stefan asked for Agoda, Expedia, Trip.com, Hopper Homes,
Tripadvisor and Google Vacation Rentals. Every platform except Google connects through the same Channex screen the
tab already opens, so most of the work is telling Domits that these platforms exist: a tile, a checklist, a guide,
and the codes Channex uses for them.

## Goals, non-goals, anti-goals

- Goal: a host can turn on Expedia, Agoda, Trip.com or Hopper Homes the same way as Booking.com: tick the checklist,
  connect in the Channex screen, see the tile go Syncing… then Live, see bookings in the Sync status card, and turn
  the platform off again.
- Goal: the Google Vacation Rentals tile is on the page, with the badge "Not available yet" and its switch off and
  disabled.
- Non-goal: a live connection test on each platform (no test properties; Stefan agreed). Google Vacation Rentals
  content (photos, description, policies) sent to Channex: that is the Google work planned for January.
- Anti-goal: a tile that says Live or "bookings imported" for something Domits cannot see. A host who loses
  existing bookings on connect without being told.

## Tripadvisor is left out

Tripadvisor stopped taking vacation rental bookings on 1 November 2024 and takes no new owners. The rentals still
shown on Tripadvisor come from Vrbo and are booked on Vrbo, so a host who connects Vrbo through Domits already
appears there. Channex lists the code (TRA) but has no Tripadvisor connection guide.
Source: https://www.rentalscaleup.com/tripadvisor-shuts-down-vacation-rental-bookings/

## What Channex says per platform

| | Expedia | Agoda | Trip.com | Hopper Homes |
|---|---|---|---|---|
| Iframe filter code | EXP | AGO | CTP | HPH |
| Channels API adapter code (`attributes.channel`) | `Expedia` | `Agoda` | `CTrip` | `HopperHomes` |
| Host does first, on the platform | Rooms and Rates > Connectivity Settings: Channex for connectivity and bookings | YCS > Settings > Property Settings > Optional Settings: enable channel manager mode, choose Channex | eBooking > Rates & Availability > Connectivity Settings: choose Channex | Sign up at hosts.hopper.com/signup/channex, answer Yes to "integrating with a PMS", choose Channex |
| Entered in the Channex screen | Hotel ID (Expedia property ID), Min Stay Type, Booking Total Type | Hotel ID, tax setting | Hotel ID, tax setting | Host Email (the email used at Hopper sign-up) |
| Existing bookings imported | Yes (`load_future_reservations`) | No: the adapter has no actions | Yes (`load_future_reservations`, created or changed in the last year) | No: the adapter has no actions |
| Warnings | 2-factor login on the extranet | Mapping is always multi occupancy | Some guest details or bookings may be missing | USD only, other currencies converted; never delete the channel (Hopper does not allow a reconnect) |

Sources: docs.channex.io channel mapping guides (expedia, agoda, ctrip-trip.com, hopper-homes), channel API examples
(expedia, agoda, ctrip, hopper-homes), channel codes.

## Hopper Homes: HOPH in the connect screen (17 Dec 2026)

After the backend went live, the Channex connect screen offered Agoda, Expedia and Trip.com, but not Hopper Homes,
although the screen is asked for `HPH`. Channex's Channel IFrame page lists the codes its connect screen supports, and
HPH is not among them; its API docs say a Hopper Homes connection is made with a separate "create host" call instead of
the normal channel creation. So Hopper Homes shows like Google Vacation Rentals: "Not available yet", switch locked, and
"In development" in the marketplace. Its checklist lines, note and guide stay in the code, ready for when it can be
connected. Next step: ask Channex support whether Hopper Homes can be offered in the connect screen; if not, it needs
its own connect flow (the "create host" call).

Update the same day: Channex support answered that the connect screen uses `HOPH` for Hopper Homes for now, and
that they will fix `HPH`. The backend asks for both (`...,CTP,HOPH,HPH`) and reads `HOPH` as Hopper Homes, and the
tile and the marketplace card are connectable again (fix/4322-hopper-homes-hoph).

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **Chosen** | Add the four platforms to each list that already names Booking.com, Airbnb and Vrbo (frontend and backend) | Small, same pattern as today, each list keeps its own table test; about eight files touched |

## Frontend (hostchanneldistribution)

`utils/distributionStates.js`, `PLATFORMS` gets five entries, in this order on the page:

```js
{ otaCode: "BookingCom", name: "Booking.com" },
{ otaCode: "Airbnb", name: "Airbnb" },
{ otaCode: "Vrbo", name: "Vrbo" },
{ otaCode: "Expedia", name: "Expedia" },
{ otaCode: "Agoda", name: "Agoda" },
{ otaCode: "TripCom", name: "Trip.com" },
{ otaCode: "HopperHomes", name: "Hopper Homes" },
{ otaCode: "GoogleVacationRentals", name: "Google Vacation Rentals", available: false },
```

`describePlatformCard` returns, for a platform with `available: false`, before anything else:
`{ label: "Not available yet", tone: "neutral", switchOn: false, switchDisabled: true, note: null, description: null }`.
The switch stays off and disabled whatever the channel data says.

| File | Change |
|---|---|
| `utils/platformLogos.js` | Logos for the five (icon-expedia, icon-agoda, icon-tripcom, icon-hopper, icon-google in `src/images/`) |
| `utils/connectChecklist.js` | Checklist lines and connect notes below |
| `utils/connectGuides.js` | Four guides (below), with pictures where Channex has them, slugs `expedia`, `agoda`, `trip-com`, `hopper-homes` |
| `utils/disconnectConfirm.js` | `REOPEN_PLACE`: Expedia "in Expedia Partner Central", Agoda "in Agoda YCS", Trip.com "in Trip.com eBooking"; Hopper Homes uses the default "on Hopper Homes" |
| `components/SyncStatusCard.js` | The bookings table leaves out platforms with `available: false` |
| `styles/HostChannelDistribution.css` | The tile grid shows at most 3 per row; with the two Domits cards that is 10 tiles in rows of 3, 3, 3 and 1 (Google alone) on a desktop; it still wraps to 2 and 1 on narrow screens |

### Checklist lines (host text)

| Platform | Lines | Connect note |
|---|---|---|
| Expedia | In Expedia Partner Central, I chose Channex for rates, availability and reservations | none |
| Agoda | In Agoda YCS, I turned on channel manager mode and chose Channex | Existing Agoda bookings are not copied to Domits. Block those dates in your Domits calendar before you connect. |
| Trip.com | In Trip.com eBooking, I chose Channex in Connectivity Settings | none |
| Hopper Homes | I signed up for Hopper Homes and chose Channex as my software / No other channel manager is connected to this listing | Hopper Homes shows prices in US dollars, so other currencies are converted. Existing Hopper Homes bookings are not copied to Domits. Block those dates in your Domits calendar before you connect. |

The platform lines name Channex because the host picks it by that name on the platform, the same as the
Booking.com line. Every popup has the "How do I do this?" link to its guide.

### Guides

Pictures come from Channex's help articles (used with Channex's permission, 10 Dec 2026, as in the existing
guides), saved under `images/guide/<slug>/` with the browser bar cropped off. Steps without a picture show text
only. The Activate step reuses the existing Activate picture.

| Guide | Steps with a picture (help article) |
|---|---|
| Expedia | Rooms and Rates > Connectivity Settings; the Connectivity settings page with Edit; the Create Channel form; Mapping (help.channex.io/en/articles/8229536-expedia) |
| Agoda | The Create Channel form; Mapping (help.channex.io/en/articles/13780884-agoda). The YCS picture is left out: it shows another provider chosen and a real hotel name |
| Trip.com | The Create Channel form; Mapping (help.channex.io/en/articles/8229275-ctrip-trip-com) |
| Hopper Homes | none: the help article has no pictures (help.channex.io/en/articles/13781052-hopper-homes) |


- Expedia. On Expedia: log in to Partner Central (it asks for a second login step), open Rooms and Rates >
  Connectivity Settings and choose Channex for both connectivity and bookings. Note your Expedia property ID.
  In Domits: turn on Expedia, tick the line, Continue, click Create; choose Expedia, enter the property ID as
  Hotel ID, keep Min Stay Type on Arrival, Test Connection; map your room and rate, Save; Actions > Activate.
- Agoda. On Agoda: in YCS open Settings > Property Settings > Optional Settings, tick "enable channel manager mode",
  choose Channex, Save. Note your Agoda Hotel ID. Block your existing Agoda bookings in the Domits calendar.
  In Domits: turn on Agoda, tick the line, Continue, Create; choose Agoda, enter the Hotel ID, Test Connection
  (if it fails, ask Agoda support to confirm the connection); map every occupancy, Save; Actions > Activate.
- Trip.com. On Trip.com: in eBooking open Rates & Availability > Connectivity Settings, search Channex, Continue,
  Connect (if the option is missing, mail lodgingsupport@trip.com). Note your Trip.com hotel ID.
  In Domits: turn on Trip.com, tick the line, Continue, Create; choose Ctrip, enter the Hotel ID, Test Connection;
  map your room and rate, Save; Actions > Activate.
- Hopper Homes. On Hopper: sign up at hosts.hopper.com/signup/channex, set your password from the welcome email,
  answer Yes to integrating with a PMS and choose Channex. Block your existing Hopper bookings in the Domits
  calendar. In Domits: turn on Hopper Homes, tick both lines, Continue, Create; choose Hopper Homes, enter the email
  you signed up with as Host Email, Create Host; on Listings create your listing and Activate; on Mapping map it
  to your room and rate, Save; Actions > Activate. Turning Hopper Homes on again: in the channel list, open
  Actions and click Activate on your existing Hopper Homes channel. Do not create a new one: Hopper does not allow
  an old account to reconnect.

### The two Domits cards (asked by Stefan, 17 Dec 2026)

The first two tiles, before Booking.com, in the same tile look, with no switch: "Domits OTA Booking Channel" and
"Domits Direct Bookings". Each says Live or Not live for the selected listing and, when not live, links to the page
that makes it live.

| Card | Live when | Not live |
|---|---|---|
| Domits OTA Booking Channel | the listing is published (`NOT_PUBLISHED` is not among its missing items) | "Publish your listing" → Listings page |
| Domits Direct Bookings | the Website feature returns a site with status `PUBLISHED` for the listing | "Build your website" → Website page |

- The Domits cards show in every state of the listing. When the listing is not ready, the tab shows the existing
  notice and only the two Domits cards; the platform tiles follow once it is ready.
- The website status comes from the Website feature's own call (`fetchWebsiteSiteByPropertyId`), per listing.
  While it loads the card says "Checking…"; when it fails, "Status unknown" with "We couldn't check your website.
  Reload the page to try again." (never "Not live").
- The page subtitle becomes "Show your listings on domits.com, your own website and other booking platforms."
- Files: `utils/domitsChannels.js` (rules), `hooks/useWebsiteCheck.js`, `components/DomitsChannelCard.js`,
  `components/DomitsChannelCards.js`, `components/PlatformCardsSection.js` (wiring).

### Marketplace cards (asked by Stefan, 17 Dec 2026)

The integration marketplace (`hostintegrations/utils/integrationCatalog.js`) gets seven cards, with a description in
English, Dutch, German and Spanish:

| Card | Status | Leads to |
|---|---|---|
| Domits OTA Booking Channel, Domits Direct Bookings | Available, also without Distribution access | Distribution page; without access straight to Listings / Website |
| Expedia, Agoda, Trip.com, Hopper Homes | Available | Distribution page, like Booking.com (without access: On request, Sales) |
| Google Vacation Rentals | In development | Sales, like SiteMinder |

The button keeps the marketplace's shared label "Connect" (Enes, 17 Dec).

## Backend (.shared/channelManagement)

| File | Change |
|---|---|
| `utils/channexIframeUrl.js` | `SUPPORTED_CHANNELS = "BDC,ABB,VRB,EXP,AGO,CTP,HOPH,HPH"` (HOPH added 17 Dec, see the Hopper Homes section). Google (GHA) is not added: its tile cannot be turned on |
| `providers/channex/providerClient.js` | `OTA_CODE_BY_CHANNEX_CODE`: `Expedia`, `EXP` → Expedia; `Agoda`, `AGO` → Agoda; `CTrip`, `Ctrip`, `CTP` → TripCom; `HopperHomes`, `HPH` → HopperHomes. An unknown code is still logged as `CHANNEX_UNKNOWN_CHANNEL_CODE` |
| `utils/upcomingOtaBookings.js` | `OTA_CODE_BY_SOURCE`: `expedia` → Expedia; `agoda` → Agoda; `ctrip`, `trip.com` → TripCom; `hopperhomes`, `hopper homes`, `hopper` → HopperHomes (matched loosely, as Airbnb and Vrbo were) |
| `utils/listingSyncStatus.js` | `bookingsImported` is `ADD_YOURSELF` for every platform without an import: Vrbo, Agoda and Hopper Homes (one set instead of the Vrbo check) |

Nothing changes in the connect, disconnect, outbox or booking flows: they already work per channel, not per platform.
Disconnect deactivates the Channex channel and never deletes it, which is what Hopper Homes requires. Turning a
platform on again opens the same Channex screen, where the host activates the existing channel.

The import service needs no change: it reads the channel's actions and makes no call when
`load_future_reservations` is missing (Agoda).

## Failure modes

| What happens | Handled by | Host sees |
|---|---|---|
| Channex returns an adapter code Domits does not know | Channel dropped and `CHANNEX_UNKNOWN_CHANNEL_CODE` logged | Tile stays Not connected after connecting; the log names the real code, which is then added |
| A booking's `ota_name` is spelled differently than expected | Booking is stored and blocks the dates as usual | The booking is missing from that platform's row in the Sync status card; fixed by adding the spelling |
| Agoda or Hopper Homes bookings from before the connect | Connect note and guide step | "Block those dates in your Domits calendar" before connecting, "Add yourself" in the post-connect checks |
| The Google switch is clicked | Switch is disabled | Nothing happens; the badge says Not available yet |
| The website check fails or is slow | `usePropertyScopedRequest` error state | Direct Bookings card says "Checking…", then "Status unknown" with what to do; never "Not live" |

## Tests (test-first)

- `distributionStates`: Google tile is Not available yet, switch off and disabled, also when a channel row exists;
  the four new tiles start as Not connected with the platform name in the sentence.
- `connectChecklist`, `connectGuides`, `disconnectConfirm`: table tests for the new platforms, `connectGuidePath`
  for the four slugs, no guide for Google.
- `SyncStatusCard`: the table has no Google row.
- `domitsChannels`: Live, Not live with its link, Checking and Status unknown per card; `PlatformCardsSection`: the
  Domits cards come first, have no switch, and show alone with the notice for an unpublished listing.
- Marketplace catalog: the seven cards, their status and link, with and without Distribution access, texts in four
  languages.
- `channexIframeUrl`: the channels filter includes EXP, AGO, CTP and HPH and not GHA.
- `providerClient` channel listing: each new adapter and short code maps to its otaCode.
- `upcomingOtaBookings`: each new source spelling maps to its otaCode.
- `listingSyncStatus`: Agoda and Hopper Homes give ADD_YOURSELF; Expedia and Trip.com follow the import result.

## Delivery

Two PRs: backend (#4329) and frontend. Backend changes are live for www.domits.com as soon as they merge into
acceptance, the tiles only with the release to main, so both PRs are merged and released to main on the same day.
Otherwise a host could connect a platform in the Channex screen that has no tile yet.

## Open points

- `ota_name` for the new platforms is not listed in the docs; the source map accepts the likely spellings.
