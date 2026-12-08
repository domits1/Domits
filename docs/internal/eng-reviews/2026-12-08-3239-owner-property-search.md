# feat(owner-management): search owners by property title

Pull request: #4199
Issue: #3239
Reviewed commit: a83fd05
Result: no blocking findings

## Findings

No findings.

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
- A regression test searches a current property title, confirms unrelated owners are excluded, includes owners with missing/null property data, and verifies typing does not make another list request.
- English, Dutch, German and Spanish search placeholders now mention properties.
- No backend, API, database, authorization or dependency changes.

## Failure modes

| Path | Failure | Test / handling | User impact |
|---|---|---|---|
| Owner has no properties | `properties` is missing or not an array | Guarded with `Array.isArray`; existing owner fields remain searchable | Search remains usable |
| Property entry is incomplete | Entry is null or has no string title | Optional property access and string filtering; covered by the new regression test | Incomplete property data is ignored |
| Search has no match | Query does not match an owner or property title | Existing translated no-results state remains in place | User can edit or clear the query |

## Not in scope

- Historical property assignments: the existing owner list supplies current assignments only.
- Backend search or pagination: the current endpoint already returns the complete host-scoped list.
- New filters, sorting or URL-persisted search: separate Owner Management work.
- Changes to owner/property authorization: existing host scoping remains authoritative.

## Test status

The focused Jest regression test is included. Local test execution was not available during this change; CI results should be checked on PR #4199 before merge.
