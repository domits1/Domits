# feat(hostproperty): show the stored location with a pin in the listing editor (#778)

Pull request: #4275
Issue: #778 (related only)
Reviewed commit: e7fcbd850
Result: no blocking findings. Three reviews, one per commit, each on the staged diff.

## Review by Karim (changes requested on #4275)

| Point | Finding | What we did |
|---|---|---|
| Blocking | A changed address that geocoding cannot place kept the old latitude and longitude, so the editor showed the old pin as the stored location and the note never showed | Fixed by merging #4269 (`hasAddressChanged` in `updatePropertyLocationById` clears the point when the address changed and keeps it when it did not). No merge conflict. `propertyService.hostLocationRefresh.test.js` pins it on the owner route. Mutations: no clearing fails the changed-address case, clearing always fails the same-address case |
| d | The comments in `hostPropertyApi.js` said every save sends the location, which is not true for an incomplete address | Fixed here |
| a, b, c | a: `savedAddressRef` is updated after a save even when the address was incomplete and no location was sent, so the "address changed" hint disappears. b: a failed refetch after a good save shows "Save the address to try again", which is wrong. c: the refetch result is applied when the host opened another listing while it was loading | Follow-up pull request, left out here only to stay under 1000 lines. a: update it only when `getLocationPayload(address)` is not undefined. b: `fetchStoredLocationPoint` returns null for no point and `{ failed: true }` for a load failure, and the editor shows "We couldn't load the stored location. Reload the page to see it." with no pin. c: ignore the result when `propertyId` changed during the await. Each gets a test and a mutation check |

The host route reads the location row twice (the shared full-location read, then the exact point). We keep it: the shared read also feeds the guest with a booking, the website snapshot and the admin review and must stay without coordinates, and one combined read means changing that shared read and its mapper. The second read is one row by property id, once per editor open and per save.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (7/10) | HostPropertyOverviewTab, commit 3 | After a save the pin stayed on the old point until the page was opened again | Fixed in the commit after it: the editor reads the point again after every successful save |
| P5 (8/10) | backend/functions/PropertyHandler/util/exactCoordinates.js | Third copy of the range rule (+-90 / +-180) next to `approximateCoordinates.js` and the frontend | Accepted. Pull request #4269 still changes `approximateCoordinates.js`, so touching it here would conflict. Unify after #4269 is merged |
| P5 (8/10) | HostPropertyTabContent.js, map iframe | The iframe sends the exact point to Google when the host opens the tab | Accepted. It is the existing Google embed, shown only to the owner, and it is the reason for the footer text |
| P5 (8/10) | HostPropertyEditor.js:615 | The save button stays disabled for one extra GET after a save | Accepted. It stops a second save while the pin is read again |

## Privacy: who gets the exact point

Only the host route adds it. `getFullPropertyByIdAsHost` merges the point from `getExactLocationCoordinates` after `authorizePropertyOwnerOrCoHostRequest`, and the response is sent with `draftResponseHeaders` (no-store).

`mapDatabaseEntryToFullLocation` and `getFullPropertyAttributesWithFullLocation` are not changed. That path is shared with the guest booking route, the website snapshot and the admin review, and a test pins that it has no coordinates. `propertyService.exactLocationAccess.test.js` checks the host route (exact point) and the public, guest, booking-guest, full-location and review reads (no point beyond the rounded public one).

On the web side the point lives in its own state, `locationPoint`. It is not part of `address`, so `getLocationPayload` (six fields) cannot send it back, and the website stale check compares only city and country.

## Website editor check

Done before the backend commit. The website editor reads `hostDashboard/single`. Draft save sends only overrides and completion, publish and unpublish send only the property id, and preview sync sends the draft id. The template model copies only city and country (`buildWebsiteTemplateModel.js:621-623`). `buildStaticSiteMetadata` has a test that it carries no coordinates. `buildListingDigest` compares the location as `[city, country]`, so the stale banner does not change, and a test now pins it. Other readers of `single` (messages, calendar, reservation details, onboarding) do not read or store the point.

## Decisions

- Footer text: "The pin is the location stored for your property. Only you and your co-hosts see this exact point. Guests see an approximate area until their booking is confirmed." It says what guests see before and after confirmation, so it does not promise that guests only ever see an area.
- Refetch after every save: a save with a complete address sends it and the backend geocodes it again, so such a save can move the point.
- A failed refetch gives no point. The note and the city map show instead, because the old pin next to a changed address would be wrong.
- Hint "You changed the address...": shown only while the form address differs from the saved one and a pin is shown.
- A small copy of the point helpers lives in the host feature. It does not import from bookingengine.

## Failure modes

- No stored point (geocoding found nothing, or a half point): note and city map. Tested.
- Out-of-range or non-numeric stored values: treated as no point, never put in the map URL. Tested.
- Refetch fails: no pin, note shown, error logged. Tested in `fetchStoredLocationPoint.test.js` and the editor test.

## Tests and mutation checks

Backend: 32 new tests. Mutations that failed the tests: exact point in the full mapper (7), exact point merged into the shared full-location read (7), public mapping unrounded (6), host route without the merge (4).

Web: mutations that failed the tests: URL built from the address (2), latitude and longitude swapped (3), validity removed (13), numeric strings accepted (10), point put in the address (1), point in the location payload (1), digest includes coordinates (3), no refetch after save (2), address always counted as unchanged (6), failed refetch rethrown (2), saved address not updated by a save (1).

The editor wiring has a render test, `HostPropertyEditor.locationPin.test.js`: pin on open, hint after a change, new pin after Save, and note after a failed refetch.

Full suites match the baseline: web 5 failed (`panoramaElitePagesPin`, `websiteEditorPageSiteProperties`, both already failing on acceptance), backend failing suites the same as on acceptance.

## Not in scope

- Dragging the marker to correct the point. Waiting for the map provider decision.
- Unifying the three copies of the range rule. #4269 is merged, so it goes with the follow-up.
- Backfilling points for older properties. That is #4270.
