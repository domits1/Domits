# docs: design for the SiteMinder connect screen #603

Pull request: #4231
Issue: #603
Reviewed commit: the design note before 2abbb326c
Result: no blocking findings; three fixed in the note before the commit

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | siteMinderMappingService.js `#checkHotelIsFree` | The first host who types a hotel code gets the hotel. SiteMinder assigns the code and has no step where a property proves it is our customer, so on a self-service screen a host could take over another hotel and open or close its rooms. | This is why the design exists: Domits staff assign a hotel to a host (option A, agreed with Tufan), and the host only links villas of hotels assigned to him. |
| P2 (8/10) | the note, host routes | `resolveAuthenticatedUserId` returns null when the route has no Cognito authorizer. The note did not say what happens then. | Fixed in the note: no user id gives 401 and calls nothing. |
| P3 (7/10) | the note, connect screen | It did not say where the list of the host's villas comes from. | Fixed in the note: the property list the web app already loads; the link route checks ownership again. |
| P4 (5/10) | integrationAccountRepository.js `findByChannelAndExternalAccountId` uses `getOne` | There is no unique constraint on the hotel code, so two assign runs at once could make two rows. | Accepted and written down: only staff run the task, and it checks for an existing row first. |

## Karim's review (changes requested on 33a5d4996)

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P1 (9/10) | integrationPropertyRepository.js:40 `.where("p.integrationAccountId = :a", ...)` | With one account per hotel, the "already linked to another hotel" check only looks inside one account. A host with two hotels can link the same villa in both. The worker then stops it with `SITEMINDER_ROOM_TYPE_AMBIGUOUS` (siteMinderAvailabilityWorker.js:126) while both rooms keep selling. | Fixed in the note: rule L1, one active SiteMinder link per villa over all the host's hotels, checked with `listActiveByDomitsPropertyId`, with a test with two hotels of one host. In PR 1. |
| P1 (9/10) | siteMinderMappingService.js:164 `const ofThisHotel = ...` | The note said unlinking is out of scope, but a link to another room type already switches the old one off, and SiteMinder keeps its last availability. | Fixed in the note: rule L2, the link refuses another room type for a villa that is already linked in this hotel (`SITEMINDER_VILLA_ALREADY_LINKED`) until there is an unlink flow. In PR 1. |
| P3 (8/10) | the note, PR 1 and Not in scope | "Refuses a hotel of another host" and "staff can assign it again" did not fit, and `IntegrationAccountRepository.update` (line 62) cannot change `userId`. | Fixed: rule L3, an owner change is refused for now. |
| P3 (8/10) | the note, PR 2 | A link made while `SITEMINDER_AVAILABILITY_ENABLED` is off has `fullSyncQueued: false`, and linking again does not queue it later. | Fixed: the note points to the steps that run `full-sync` with `all`. Turning it back on already had one. The first enablement had none, so a villa linked before go-live would never get its nights; that step is added to Enablement Steps as step 5. |
| P3 (7/10) | the note, GET hotels | It did not say what the host sees when SiteMinder times out while the rooms load. | Fixed: that hotel comes back with `roomsError: "SITEMINDER_UNAVAILABLE"`, and the screen says SiteMinder did not answer, with a retry. |
| P3 (7/10) | the note, connect screen | Two fast clicks on Link can both pass the room check. | Fixed: the button is disabled while its request runs. The leftover race is written down under Not in scope. |
| P4 (9/10) | the note, diagram | The diagram had the villas coming from GET hotels, the text from the web app. | Fixed: both now say the web app loads the villas. |

## Second round (Karim, elcoleta, Nishchal approved on e5b301cf0)

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | siteminder-availability-schedule.md, Enablement Steps 6 | After `full-sync all` in step 5, the next run sends every linked villa, at most 25 per run (`VILLAS_PER_RUN`, siteMinderAvailabilityWorker.js:7), so `sent: 1` was wrong. Raised by elcoleta (fix before merge) and Karim. | Fixed: a new step 6 runs the test event until the outbox query returns no rows, and the calendar test is step 7. |
| P3 (8/10) | same, step 5 | A villa linked after step 3 already got its full sync, and SiteMinder forbids two in 24 hours. | Fixed: step 5 says to run `full-sync` per villa in that case, not `all`. |
| P3 (7/10) | the note | Two villas on one room type, correcting a wrong `userId`, the Full Sync section and L2, a unique key on the hotel code, and the host routes never starting a task. | Written down in the note under "From the second review", for PR 1 and PR 2. |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible |
|---|---|---|---|---|
| `assign-hotel` | SiteMinder does not know the hotel code | planned in PR 1 | refused before anything is stored | yes, the task fails |
| `assign-hotel` | the hotel belongs to another host | planned in PR 1 | refused | yes, the task fails |
| host link route | the route has no authorizer | planned in PR 2 | 401 | yes |
| host link route | the hotel is not assigned to this host | planned in PR 1 | `SITEMINDER_HOTEL_NOT_ASSIGNED` | yes, on the screen |
| host link route | the villa is already linked in another hotel of the host | planned in PR 1 (two hotels, one host) | `SITEMINDER_PROPERTY_ALREADY_MAPPED` | yes, on the screen |
| host link route | the villa is already linked to another room type in this hotel | planned in PR 1 | `SITEMINDER_VILLA_ALREADY_LINKED` | yes, on the screen |
| GET hotels | SiteMinder times out for one hotel | planned in PR 2 | `roomsError` on that hotel, the others still load | yes, "SiteMinder did not answer" |
| host link route | two requests for one villa at the same second | no | the worker stops the villa with `SITEMINDER_ROOM_TYPE_AMBIGUOUS` | yes, as needing attention, but both rooms keep their last availability |

## What already exists

- `SiteMinderMappingService.syncRoomType` does the linking, including the full sync in one transaction (#4226).
- `IntegrationAccountRepository.findByChannelAndExternalAccountId` finds the account of a hotel.
- `IntegrationPropertyRepository.listActiveByDomitsPropertyId` finds every active hotel link of a villa; the worker already uses it, and L1 reuses it.
- The runbook step "To turn it back on" (Rollback / Disable) already runs `full-sync` with `all`; Enablement Steps gets the same step.
- `resolveAuthenticatedUserId` in `.shared/channelManagement/utils/channelAuthenticatedUser.js` reads the host from the token, as the Distribution routes do.

## Not in scope

- Unlinking, a staff screen, moving a hotel to another host, and two links at the same second: see the note.
