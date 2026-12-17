# fix(amenities): replace the Essentials amenity Elevator with Towels (#122)

Pull request: #<number>
Issue: #122
Reviewed commit: 361538bb8
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (8/10) | frontend/web/src/store/amenities.js:121 | The entry keeps id 94 and only changes the label to "Towels". Listings store only the amenity id, so listings that already ticked Elevator now read as Towels, and the home "Towels" filter matches them. | Accepted, because the issue asks for a rename and a new id would need a new row in `amenity_and_category`. Before release, count the `property_amenity` rows with `amenityid = '94'` to see how many listings are affected. |

## Not in scope

- The name stored for id 94 in `amenity_and_category` still says "Elevator". The backend only returns amenity ids and the web gets the names from this list, so the name is not shown anywhere.
- The mobile app has Towels under id "0" (Bathroom). The same amenity now has two ids, so filtering by Towels on the web only matches id 94.
- The `elevator` toggle in `frontend/web/src/components/base/FilterModal.jsx` is a separate filter and stays as it is.
