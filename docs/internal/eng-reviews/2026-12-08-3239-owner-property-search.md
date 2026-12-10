# feat(owner-management): search owners by property title

Pull request: #4199
Issue: #3239
Reviewed commit: 137b5c9
Result: no blocking findings after correcting the initial regression-test fixture

## Findings

- [P3] (confidence: 10/10) `frontend/web/src/features/hostdashboard/hostowners/pages/HostOwners.test.js:131`: the first test fixture included a literal null entry in the properties array. The existing `OwnersTable` renders each array entry and expects an object, so the test crashed before it could exercise search. Fixed in 137b5c9 by using a null properties collection and a property object with a null title, both handled by the existing page/table contract.

## What already exists

- `HostOwners.js` already filters the loaded host-scoped owner list by multi-word owner name, company, email and phone terms.
- The owner list already includes current property assignments and their `property_title` values; the existing Owners table renders those titles.
- The page already applies the archived-owner visibility toggle before search and has a translated no-results state.

## Architecture

The change extends the existing in-memory search; it does not add another request or data source.

```text
listOwners()
    |
    v
host-scoped owners + current property assignments
    |
    v
archived-owner visibility filter
    |
    v
owner fields + current property titles
    |
    v
case-insensitive multi-word matching
    |
    +---- matches ----> OwnersTable
    |
    +---- no matches -> translated no-results state
```

## Verification

- `frontend/web/src/features/hostdashboard/hostowners/pages/HostOwners.js:21-31`: current property titles are added to the same searchable text, while non-string and missing values are filtered out.
- The property-title regression test verifies a matching title, owners with no properties and a property whose title is missing, and confirms typing does not make another list request.
- English, Dutch, German and Spanish search placeholders mention properties.
- No backend, API, database, authorization or dependency changes.

## Failure modes

| Path | Failure | Test / handling | User impact |
|---|---|---|---|
| Owner has no properties | `properties` is missing or not an array | Search checks `Array.isArray`; the table renders its existing no-properties state | Owner remains searchable by its other fields |
| Property has no title | The assignment title is null or missing | Search ignores non-string values; the table uses its unknown-property fallback | Other owner and property values remain searchable |
| Search has no match | Query does not match an owner or property title | Existing translated no-results state remains in place | User can edit or clear the query |

## Not in scope

- Historical property assignments: the existing owner list supplies current assignments only.
- Backend search or pagination: the current endpoint already returns the complete host-scoped list.
- New filters, sorting or URL-persisted search: separate Owner Management work.
- Changes to owner/property authorization: existing host scoping remains authoritative.

## Test status

The initial CI run failed because the regression-test fixture supplied a null property entry that the existing table does not accept. The fixture is corrected; the updated CI run must pass before merge. Local test execution was not available.
