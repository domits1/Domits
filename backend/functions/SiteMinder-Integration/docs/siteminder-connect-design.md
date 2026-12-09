# Design: the SiteMinder connect screen (#603)

Status: proposal, for review before any code is written.

## Problem

A host has to link each villa to a SiteMinder room type before Domits sends its availability. `SiteMinderMappingService.syncRoomType` does the linking, but nothing calls it yet: there is no route and no screen.

The mapping takes a hotel code from the host. SiteMinder assigns that code to the property ("HotelCode is assigned by SiteMinder during property configuration", pmsXchange Integration Requirements). Domits can call Rooms and Rates and send ARI for every hotel that is connected to our PMS code, and SiteMinder has no step where the property proves to the PMS that it is its customer. Today the first host who types a code gets the hotel (`#checkHotelIsFree`). On a self-service screen, a host who knows the code of another hotel could claim it and open or close that hotel's rooms at SiteMinder.

## Decision

Context: the hotel code comes from SiteMinder, not from the host, and Domits cannot check who owns a hotel.

Options:

| Option | How | Risk |
|---|---|---|
| A | Domits staff assign a hotel code to a host once, with the code SiteMinder sends when it connects the property. The host then links his villas himself. | One manual step per hotel. |
| B | The host types the hotel code. First come, first served. | A host can take over another hotel. |

Choice: A (agreed with Tufan on 9 Dec 2026). Who at Domits does the assign step is a question for Stefan; the code is the same either way.

Consequences: a new hotel needs a staff action before the host can link it. A host never sees a hotel that was not assigned to him.

## Data

No new table and no migration. One `channel_integration_account` row per hotel:

| Column | Value |
|---|---|
| `channel` | `SITEMINDER` |
| `externalAccountId` | the SiteMinder hotel code (today: our pmsCode) |
| `userId` | the host the hotel is assigned to |
| `status` | `CONNECTED` |

`IntegrationAccountRepository.findByChannelAndExternalAccountId` already finds a hotel's row. A host with two hotels has two rows. The worker, the inventory service and the reservation importer look accounts up by id from the property rows, so they do not change.

```
staff: assign-hotel {userId, hotelCode}
   ▼
channel_integration_account (SITEMINDER, externalAccountId = hotelCode, userId)
   ▼
host: GET hotels ─▶ rooms from SiteMinder + his villas + current links
host: POST link {hotelCode, roomTypeCode, domitsPropertyId}
   ▼
syncRoomType: account of this hotel must belong to this host ─no─▶ SITEMINDER_HOTEL_NOT_ASSIGNED
   ▼ (rules 1, 3 to 7 of the mapping stay as they are)
room type + full sync in one transaction
```

## Pull requests

1. **Assign a hotel** (backend). A task `assign-hotel` in the SiteMinder Lambda, run by hand like `full-sync`, with `{ userId, hotelCode }`. It checks that SiteMinder returns room rates for the hotel, refuses a hotel that is assigned to another host, and creates or updates the account row. `syncRoomType` stops creating an account: it needs the row of the hotel and refuses when it belongs to someone else. `#checkHotelIsFree` goes, because the assign step replaces it. The sandbox rows (`externalAccountId = PMSXTEST`) on `test` get a cleanup step in the runbook.
2. **Host routes** (backend). In the SiteMinder Lambda, behind the Cognito authorizer, using `resolveAuthenticatedUserId` from `.shared/channelManagement/utils/channelAuthenticatedUser.js`:
   - `GET /integrations/siteminder/hotels`: the host's hotels, each with its room types from Rooms and Rates and the villa each one is linked to.
   - `POST /integrations/siteminder/links`: `{ hotelCode, roomTypeCode, domitsPropertyId }`, calls `syncRoomType`, answers what it answers, including `fullSyncQueued`.
   The user id comes only from the token, never from the body. Without a user id in the token the route answers 401 and calls nothing, so a route that was added without the authorizer fails closed.
3. **Connect screen** (web). The SiteMinder card under Integrations opens a page: per hotel, a row per room type with a choice of the host's villas and a Link button. The villas come from the host's property list the web app already loads; the link route checks again that the villa is the host's (`#checkOwner`). It shows the error codes of the mapping in plain words. Behind a feature flag until go-live.

Each pull request is small and works on its own. 1 and 2 can be merged while `SITEMINDER_AVAILABILITY_ENABLED` is off.

## What has to happen outside the code

- API Gateway: a resource for the two routes with the Cognito authorizer, CORS and a deployment (DevOps or a senior).
- The SiteMinder Lambda still has `.deployment-disabled`. It has to be deployed before the routes work.
- Stefan: who assigns a hotel to a host, and how the host asks for it.

## Not in scope

- Unlinking a villa or a hotel. SiteMinder keeps the last availability of an unlinked room type; that needs its own flow.
- A staff screen for the assign step. The Lambda task is enough while there are only a few hotels.
- A unique constraint on the hotel code. DSQL could add one, but two `assign-hotel` runs for the same hotel at the same moment only happen if two staff members do it at once; the task checks for an existing row first.
- Moving a hotel to another host. Staff can assign it again; the villas of the old host have to be unlinked first.
