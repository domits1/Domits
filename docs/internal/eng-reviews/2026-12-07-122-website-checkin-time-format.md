# fix(website): show check-in and check-out times as HH:MM on published websites (#122)

Pull request: #<number>
Issue: #122
Reviewed commit: edb6c2e9e
Result: no blocking findings

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (6/10) | frontend/web/src/features/hostdashboard/website/rendering/templates/elite/eliteSitePropertyRequestDetails.js:54 | The guest reads "Check-in from 09:00" while the house rules fingerprint still uses the stored `09:00:00`. | Accepted, because it is the same time, and the fingerprint must stay equal to the one the backend builds from the stored value (`websiteGuestHouseRules.js:60`). A test checks both match. |

## Not in scope

- `buildStaticSiteMetadata.js:229` keeps sending times with seconds in the search metadata, which is the expected format there.
- Changing the stored check-in times or the backend fingerprint.
