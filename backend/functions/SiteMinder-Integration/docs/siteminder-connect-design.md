# Design: the SiteMinder connect screen (#603)

Status: PR 1 (assign a hotel, L1 to L3) and PR 2 (host routes) are built. PR 3 is still to do.

## Problem

A host has to link each villa to a SiteMinder room type before Domits sends its availability. `SiteMinderMappingService.syncRoomType` does the linking. The host routes of PR 2 call it, but there is no screen yet.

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
host: GET hotels ─▶ per hotel: rooms from SiteMinder + current links
web app: the host's villas ─▶ from the property list it already loads
host: POST link {hotelCode, roomTypeCode, domitsPropertyId}
   ▼
syncRoomType: account of this hotel must belong to this host ─no─▶ SITEMINDER_HOTEL_NOT_ASSIGNED
   ▼
villa already linked in another hotel of this host ─yes─▶ SITEMINDER_PROPERTY_ALREADY_MAPPED
   ▼
villa already linked to another room type in this hotel ─yes─▶ SITEMINDER_VILLA_ALREADY_LINKED
   ▼ (rules 1, 3 to 7 of the mapping stay as they are)
room type + full sync in one transaction
```

## Rules for a link

These come on top of the rules the mapping already has, so they are called L1 to L3.

- **L1. One active SiteMinder link per villa, over all the host's hotels.** With one account per hotel, the shared check in `integrationPropertyRepository.upsert` (line 40) only looks inside one account. Without a new rule a host with two hotels could link the same villa in both. The worker then finds two room types for the villa and stops sending its availability with `SITEMINDER_ROOM_TYPE_AMBIGUOUS`, while both rooms keep selling at SiteMinder. So `syncRoomType` looks up the villa's active property rows with `listActiveByDomitsPropertyId`, and refuses with `SITEMINDER_PROPERTY_ALREADY_MAPPED` when one of them belongs to another SiteMinder account. Test: one host, two hotels, the same villa; the second link is refused and nothing is written.
- **L2. No switch to another room type.** Today `syncRoomType` switches off the other room types of the villa in the same hotel (`#deactivateRemoved`, line 164). SiteMinder then keeps the last availability of the old room type, so it keeps selling. Until there is an unlink flow, `syncRoomType` refuses a link to another room type of a villa that already has an active room type in this hotel, with `SITEMINDER_VILLA_ALREADY_LINKED`. The screen says: "This villa is already linked to another room. Ask Domits to change it." Linking the same room type again stays allowed. Test: a villa linked to room A, a link to room B is refused, and room A stays active.
- **L3. A hotel of another host is refused.** `assign-hotel` refuses a hotel that already has a row for another host, with `SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST`. `IntegrationAccountRepository.update` cannot change `userId` anyway. Moving a hotel to another host is not possible for now.

## Pull requests

1. **Assign a hotel** (backend). A task `assign-hotel` in the SiteMinder Lambda, run by hand like `full-sync`, with `{ userId, hotelCode }`. It checks that SiteMinder returns room rates for the hotel, refuses a hotel that is assigned to another host, and creates or updates the account row. It brings L1, L2 and L3 from the rules above, each with its test. `syncRoomType` stops creating an account: it needs the row of the hotel and refuses when it belongs to someone else. `#checkHotelIsFree` goes, because the assign step replaces it. No cleanup of old rows is needed: the tables exist only in `main`, and `main` had no SiteMinder accounts on 15 December 2026.
2. **Host routes** (backend). In the SiteMinder Lambda, behind the Cognito authorizer, using `resolveAuthenticatedUserId` from `.shared/channelManagement/utils/channelAuthenticatedUser.js`:
   - `GET /integrations/siteminder/hotels`: the host's hotels, each with its room types from Rooms and Rates and the villa each one is linked to. The villas themselves come from the web app, not from this route. When SiteMinder times out or fails for a hotel, that hotel comes back with `roomsError: "SITEMINDER_UNAVAILABLE"` and only the rooms that are already linked, so the host still sees the links and the screen can tell it apart from a hotel without rooms. The other hotels still load.
   - `POST /integrations/siteminder/links`: `{ hotelCode, roomTypeCode, domitsPropertyId }`, calls `syncRoomType`, answers what it answers, including `fullSyncQueued`.
   The user id comes only from the token, never from the body. Without a user id in the token the route answers 401 and calls nothing, so a route that was added without the authorizer fails closed.
3. **Connect screen** (web). The SiteMinder card under Integrations opens a page: per hotel, a row per room type with a choice of the host's villas and a Link button. The villas come from the host's property list the web app already loads; the link route checks again that the villa is the host's (`#checkOwner`). It shows the error codes of the mapping in plain words. A hotel with `roomsError` shows "SiteMinder did not answer. Try again later." with a retry button, not an empty list. The Link button is disabled while its request runs, so two fast clicks do not send two links. The server rules above stay the real check. Behind a feature flag until go-live.

Each pull request is small and works on its own. 1 and 2 can be merged while `SITEMINDER_AVAILABILITY_ENABLED` is off.

A link made while `SITEMINDER_AVAILABILITY_ENABLED` is off is saved with `fullSyncQueued: false`, because the outbox writer writes nothing. Linking the same room type again does not queue it later, because the room type is already linked. Those villas get their full sync when availability is turned on: in `siteminder-availability-schedule.md`, step 5 of Enablement Steps (the first time) and step 2 of "To turn it back on" under Rollback / Disable both run `full-sync` with `all`.

## From the second review, for PR 1 and PR 2

- PR 1: two tabs can also link two different villas to the same room type. The worker does not see that, because each villa then has one room type, so `#checkRoomIsFree` (siteMinderMappingService.js:149) needs the same care as L1. The test covers it.
- PR 1: `assign-hotel` checks that the host exists, and allows a new owner while the hotel has no linked villa, so a wrong `userId` can be corrected. L3 only refuses a move once villas are linked.
- PR 1: the Full Sync section of `siteminder-availability-schedule.md` still describes moving a villa to another room type, which L2 refuses. It is updated with L2.
- PR 1: a unique key on the hotel code is considered, so two `assign-hotel` runs at once cannot make two rows.
- PR 2: the host routes can never start `assign-hotel` or another task. The Lambda picks the task from the event, and the routes only call `syncRoomType` and the hotels read.

## What has to happen outside the code

- API Gateway: a resource for the two routes with the Cognito authorizer, CORS and a deployment (DevOps or a senior).
- The SiteMinder Lambda still has `.deployment-disabled`. It has to be deployed before the routes work.
- Stefan: who assigns a hotel to a host, and how the host asks for it.

## Not in scope

- Unlinking a villa or a hotel. SiteMinder keeps the last availability of an unlinked room type; that needs its own flow. Until then the link route refuses a switch to another room type (L2).
- A staff screen for the assign step. The Lambda task is enough while there are only a few hotels.
- A unique constraint on the hotel code. DSQL could add one, but two `assign-hotel` runs for the same hotel at the same moment only happen if two staff members do it at once; the task checks for an existing row first.
- Moving a hotel to another host. `assign-hotel` refuses it for now (L3). It needs the unlink flow first, because the villas of the old host are still linked.
- Two links at the same moment. The checks read and then write, so two requests at the same moment can both pass them. Two villas on one room would not be noticed by the worker, because each villa then has one room. So `syncRoomType` looks at the room again after it wrote the link, and when another villa is active on it, it switches its own link off and refuses with `SITEMINDER_ROOM_TYPE_ALREADY_MAPPED`. When two requests do this at the same moment, both can switch themselves off. That fails safe, and the host links again. The same villa on two rooms or in two hotels at the same moment is still only found by the worker, which stops sending for that villa with `SITEMINDER_ROOM_TYPE_AMBIGUOUS` and marks it as needing attention. Both rooms then keep their last availability at SiteMinder until staff fix the links, so this is visible but not safe; it needs the same host in two tabs at the same second. The disabled button of PR 3 stops double clicks from one screen.
