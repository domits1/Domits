# feat: assign a SiteMinder hotel to a host, and the link rules L1 to L3 #603

Pull request: to be opened
Issue: #603
Reviewed commit: 6e1f01ebd
Result: no blocking findings

This is PR 1 of the connect screen design (`backend/functions/SiteMinder-Integration/docs/siteminder-connect-design.md`, merged in #4231). Each step was reviewed against its own staged diff before its commit, and the whole branch was reviewed again at the end.

## What changed

1. **Refactor, no behaviour change.** Reading the rooms of a hotel and the mapping error moved into `siteMinderHotelRooms.js` and `siteMinderMappingError.js`, so the assign step does not copy them.
2. **Assign a hotel.** `SiteMinderHotelAssignment.assign({ userId, hotelCode })` gives a host one `channel_integration_account` row per hotel, with the hotel code as `externalAccountId`. It checks that the user has a Domits property and that SiteMinder returns room rates for the hotel. It moves a hotel to another host only while none of its villas is linked, so a wrong `userId` can be fixed (L3).
3. **The `assign-hotel` task** in the SiteMinder Lambda, run by hand with `events/siteminder-assign-hotel.event.json`. It has no kill switch, because it sends nothing to SiteMinder.
4. **A link needs an assigned hotel.** `syncRoomType` no longer creates an account. It needs the `CONNECTED` account of the hotel, and it must belong to the host (`SITEMINDER_HOTEL_NOT_ASSIGNED`). `#checkHotelIsFree` is gone, because the assign step replaces it.
5. **L1.** One SiteMinder link per villa over all hotels of the host (`SITEMINDER_PROPERTY_ALREADY_MAPPED`). A link to another channel stays allowed.
6. **L2.** No switch to another room type in the same hotel (`SITEMINDER_VILLA_ALREADY_LINKED`). The part of `#deactivateRemoved` that switched the old room type off is gone, because L2 means there is never one to switch off.
7. **Docs.** The Mapping section of `siteminder-pmsxchange.md` describes the assign step and the new rules, with a cleanup for the old sandbox rows on `test`. The Full Sync section of `siteminder-availability-schedule.md` no longer describes moving a villa.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | siteMinderHotelAssignment.js `findByChannelAndExternalAccountId` then `#create` | Two `assign-hotel` runs for a new hotel at the same moment can both find no row and create two accounts. There is no unique key on the hotel code. | Accepted, as in the design note: only staff run it, by hand, for a few hotels. A unique index was considered (the review asked for it), but DSQL builds it async and it would have to be added and checked on `test` and `main` by hand. It can come with the staff screen if more people assign hotels. |
| P3 (7/10) | siteMinderMappingService.js `#checkVillaHasNoOtherHotel` and `#checkRoomLinks` | L1, L2 and the room check read and then write, so two links at the same second can both pass. | Accepted, as in the design note: the worker then stops sending for that villa with `SITEMINDER_ROOM_TYPE_AMBIGUOUS` and marks it as needing attention. PR 3 disables the Link button while it runs. |
| P3 (6/10) | index.js `ASSIGN_HOTEL_TASK`, `switchName: null` | `assign-hotel` runs without a switch. If a later route passed a `task` from a request on, a host could assign himself a hotel. | Accepted for this PR: no route exists yet, and an API Gateway event has no top-level `task`, so the handler answers 400. PR 2 must keep the host routes away from the task list; the design note already says so. |
| P3 (6/10) | siteMinderHostRepository.js `hasProperties` | "The host exists" is checked as "the user has at least one Domits property". A Cognito user without a property is refused. | Accepted: such a user has no villa to link, so there is nothing to assign yet. |
| P3 (6/10) | siteminder-pmsxchange.md, "Old sandbox rows on `test`" | Links made before this change have an account with `externalAccountId = PMSXTEST`. L1 refuses those villas until their rows are switched off. | Accepted: the runbook has the SQL. Only `test` has those rows; nothing calls the link on `main`. Run after merging. |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| `assign` | SiteMinder times out | yes | the error is thrown before anything is stored | yes, the Lambda run fails with the error |
| `assign` | SiteMinder has no room rates for the hotel | yes | `SITEMINDER_HOTEL_HAS_NO_ROOM_RATES`, nothing stored | yes, the run fails with the code |
| `assign` | wrong `userId` typed | yes | `SITEMINDER_HOST_NOT_FOUND` if the user has no property; otherwise run again with the right user while no villa is linked | yes |
| `assign` | the hotel was moved by another run in the meantime | yes (repository test) | the move only matches the host that was read, so it is refused | yes, `SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST` |
| `syncRoomType` | the hotel is not assigned, or assigned to someone else | yes | refused before SiteMinder is called, nothing written | yes, `SITEMINDER_HOTEL_NOT_ASSIGNED` |
| `syncRoomType` | the same villa linked in a second hotel | yes | refused before SiteMinder is called | yes, `SITEMINDER_PROPERTY_ALREADY_MAPPED` |
| `syncRoomType` | a villa switched to another room type | yes | refused, the old room type stays active | yes, `SITEMINDER_VILLA_ALREADY_LINKED` |
| `syncRoomType` | two links at the same second | no | the worker stops with `SITEMINDER_ROOM_TYPE_AMBIGUOUS` | yes, as needing attention in the run |

## What already exists

- `IntegrationAccountRepository.findByChannelAndExternalAccountId` finds the account of a hotel. Only `reassignUserIfCurrent` is new, in the same style as `updateStatusIfCurrent`.
- `IntegrationPropertyRepository.listActiveByDomitsPropertyId` gives the villa's links for L1.
- The worker, the inventory check and the reservation import look accounts up by id from the property rows, so one account per hotel needs no change there.
- `readHotelRooms` is shared by the link and the assign step.

## Not in scope

- PR 2, the host routes, and PR 3, the screen.
- Unlinking a villa or a hotel. Until then L2 refuses a switch, and staff switch the old room type off by hand.
- A staff screen for the assign step. The Lambda task is enough for a few hotels.
- Moving a hotel that has linked villas. It needs the unlink flow first.
- Who at Domits runs `assign-hotel`, and how a host asks for it: asked to Stefan, needed for PR 3.

## Tests

- Each step was checked against its failure: the new tests failed before their code, and the three "not assigned" tests fail on the old mapping.
- Backend suite: only the 7 suites that also fail on acceptance locally.
- The cleanup SQL first had lowercase column names. The existing migrations quote them in camelCase (`"userId"`, `"integrationAccountId"`), so the SQL was fixed before the docs commit. It has not been run yet.
- Checked that a host can have more than one SiteMinder account: the unique index `channel_integration_account_channex_user_unique` only covers `channel = 'CHANNEX'`.
