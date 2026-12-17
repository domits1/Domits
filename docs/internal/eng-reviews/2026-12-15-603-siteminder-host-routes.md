# feat: host routes for the SiteMinder connect screen #603

Pull request: #4303
Issue: #603
Reviewed commit: 9b2ca9419
Result: no blocking findings. Karim raised one important point on the first push (two villas on one room), fixed in a second push together with his four small points.

This is PR 2 of the connect screen design (`backend/functions/SiteMinder-Integration/docs/siteminder-connect-design.md`). PR 1 was #4299.

## What changed

1. **`GET /integrations/siteminder/hotels`**: the hotels of the host with their room types and the villas each room is linked to (`SiteMinderHotelOverview`).
2. **`POST /integrations/siteminder/links`**: links a villa to a room type through the existing `syncRoomType`, and turns its refusals into a status and a code.
3. **The Lambda handler** sends an event with an `httpMethod` to the host routes only. The tasks keep working as before.
4. **Docs correction from #4299.** The runbook had SQL to clean up old sandbox rows in the `test` schema. The `channel_integration_*` tables do not exist there, only in `main`. A read-only query on `main` on 15 December 2026 returned no SiteMinder accounts, so the cleanup was removed.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | siteMinderMappingService.js `syncRoomType`, the checks before the write | The checks read and then write. Two tabs of one host can link two different villas to the same room at the same second. The worker does not notice, because each villa has one room, so both calendars would be sent to one room and it can end in a double booking. The runbook said the worker would stop, which is only true for one villa with two rooms. Raised by Karim; #4299 already had it, this PR is the first one a host can reach. | Fixed: after the write, `#checkRoomStillFree` looks at the room again. If another villa is active on it, the link of this request is switched off and the answer is `SITEMINDER_ROOM_TYPE_ALREADY_MAPPED`. The runbook and the design note now say what is true. |
| P3 (6/10) | siteMinderMappingService.js `#checkRoomStillFree` | When two requests do this at the same moment, both can see the other one and both switch themselves off. | Accepted: that fails safe, no room is sold twice, and the host links again. The same villa on two rooms or in two hotels at the same second is still only found by the worker (`SITEMINDER_ROOM_TYPE_AMBIGUOUS`). |
| P3 (7/10) | siteMinderHotelOverview.js `#links` | The overview kept one villa when two active links pointed at the same room, so the screen would hide the case above. | Fixed: a room now has `domitsPropertyIds`, a list. The field `domitsPropertyId` is gone, and no screen uses it yet. |
| P3 (7/10) | siteMinderHotelOverview.js `#hotel` | A room type that is linked but no longer comes back from SiteMinder was not shown, so the host could not see why a villa is refused. | Fixed: the room is listed with the name that was saved and `inSiteMinder: false`. Only when the room rates were read; with `roomsError` the screen asks the host to try again. |
| P3 (6/10) | siteMinderHotelOverview.js `#rooms` | Every failure of the room rates read is shown as `SITEMINDER_UNAVAILABLE`, also a wrong login or a changed answer format. | Accepted: the host can do nothing about the difference, and the log line has the status, the trace token and the message. Database errors are read outside this catch and still fail the request. |
| P3 (6/10) | siteMinderHotelOverview.js `list` | All hotels of a host are read at the same time, without a limit. | Accepted: a host has a few hotels, and only staff can assign them. One after the other could pass the 29 seconds of API Gateway, because each read may take 10 seconds. |
| P3 (6/10) | index.js `routeRequest` | The path has to match exactly. Behind a custom domain with a base path the route would answer 404. | Accepted: the API is called on its own address today. It fails closed. |

## Failure modes

| Code path | Realistic failure | Test | Handling | Visible to the user |
|---|---|---|---|---|
| both routes | the route is added in API Gateway without the authorizer | yes | 401, the secret and the tables are not read | yes |
| both routes | a host sends another user id or a `task` | yes | ignored, only the token counts; a task never starts | no, nothing happens |
| GET hotels | SiteMinder times out for one hotel | yes | `roomsError` on that hotel, the others load | yes, in the screen (PR 3) |
| GET hotels | the database is down | yes | 500 with a fixed text, the error is logged | yes, "Try again later" |
| POST link | the body is not a JSON object | yes | 400, nothing is called | yes |
| POST link | the link is refused by one of the rules | yes, every code | the status and code of the rule | yes, in the screen (PR 3) |
| POST link | SiteMinder fails | yes, also through the real mapping service, which writes nothing | 502 without SiteMinder's own text | yes |
| POST link | two tabs link two villas to the same room at the same second | yes | the later link is switched off, 409 `SITEMINDER_ROOM_TYPE_ALREADY_MAPPED`; both can switch off, which fails safe | yes |

## What already exists

- `resolveAuthenticatedUserId` reads the user from the token, as in channel management.
- `syncRoomType` from #4299 has all the rules. The route adds none.
- `readHotelRooms` is shared by the link, the assign step and now the overview.
- `IntegrationAccountRepository.listByUserId` and `IntegrationRoomTypeRepository.listByAccountId` are used as they are.

## Not in scope

- The screen (PR 3).
- How a hotel gets assigned without staff. Stefan wants the host to do it without help; the options are with Stefan. These two routes are the same for every option.
- API Gateway and the deployment of the Lambda.
- Unlinking a villa.

## Tests

- The tests of both routes failed before their code, including the one that a request can never start `assign-hotel`.
- The race test failed before the check: the link succeeded while another villa already had the room.
- The overview tests failed before the change, for the list of villas and for the room SiteMinder no longer returns.
- The 502 test uses the real `SiteMinderMappingService` with a failing SiteMinder call and checks that nothing is written and no full sync is queued. It passed without a code change, because the service already behaved that way; it is there to keep it so.
- Backend suite after every commit: only the 7 suites that also fail on acceptance locally.
