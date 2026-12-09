# docs: design for the SiteMinder connect screen #603

Pull request: #<number, filled in when the pull request is opened>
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

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible |
|---|---|---|---|---|
| `assign-hotel` | SiteMinder does not know the hotel code | planned in PR 1 | refused before anything is stored | yes, the task fails |
| `assign-hotel` | the hotel belongs to another host | planned in PR 1 | refused | yes, the task fails |
| host link route | the route has no authorizer | planned in PR 2 | 401 | yes |
| host link route | the hotel is not assigned to this host | planned in PR 1 | `SITEMINDER_HOTEL_NOT_ASSIGNED` | yes, on the screen |

## What already exists

- `SiteMinderMappingService.syncRoomType` does the linking, including the full sync in one transaction (#4226).
- `IntegrationAccountRepository.findByChannelAndExternalAccountId` finds the account of a hotel.
- `resolveAuthenticatedUserId` in `.shared/channelManagement/utils/channelAuthenticatedUser.js` reads the host from the token, as the Distribution routes do.

## Not in scope

- Unlinking, a staff screen and moving a hotel to another host: see the note.
