# feat(owner-statements): preview financial source data (#633)

Pull request: #4258  
Issue: #633  
Reviewed commit: `8bf7456`  
Result: no blocking findings; 1 P2 finding fixed in this PR.

## Scope

Reviewed the nine-file frontend change for architecture, code quality, failure handling, tests and performance. The review covers the Owner Statements source-data preview and the existing API contract it consumes. The backend financial-data endpoint is not changed by this PR.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | `frontend/web/src/features/hostdashboard/hostowners/pages/HostOwnerStatements.js:109-122` | A load-more request captured the owner and period from the current preview, but its response could be appended to whichever preview was ready when the request finished. If page 2 for owner A was pending while a new preview for owner B was loaded, the late response for A could be mixed into B's results. | Fixed in `1fab5e3`: each preview and pagination request now has an identity; stale responses, errors and cleanup are ignored. Regression test added in `8bf7456` with a deferred page response that resolves after switching owners. |

## What already exists

- The page reuses the existing `listOwners` and `getFinancialSourceData` client methods.
- The existing read-only `financial-data` endpoint already scopes owner, ownership, booking and invoice queries to the authenticated host.
- The endpoint returns ownership records, paginated booking candidates, linked invoice snapshots and source-readiness warnings. It does not calculate owner earnings or initiate payouts.
- The page uses the shared UTC date helper and clearly labels the result as a source-data preview rather than a final statement.

## Failure modes

| Path | Realistic failure | Test coverage | Handling and user-visible result |
|---|---|---|---|
| Load owners | The owner request fails or the session has expired. | No rejection/401/403 component test in this PR. | The page shows a translated error; a retry button is available except for 401/403. |
| Load preview | The financial-data request fails or returns an invalid response. | The component tests cover a successful response and invalid dates, but not a rejected request or malformed response. | The page shows an alert with a translated message. The form remains available so the request can be submitted again. |
| Load another page | The next-page request fails. | The retry error path is not covered by a component test in this PR. | An inline error is shown; the load-more button remains available to retry. |
| Load another page while changing preview | A page request for the previous owner/period finishes after a new preview has loaded. | Covered by the new deferred-response regression test. | Preview and pagination request IDs prevent stale responses, errors and cleanup from affecting the new preview. |

## Data flow

```text
Owner Statements page
   ├── listOwners()
   │      └── owner selector
   │
   └── selected owner + UTC date range
          └── getFinancialSourceData()
                 └── existing read-only financial-data endpoint
                        ├── ownership records
                        ├── booking candidates
                        ├── linked invoice snapshots
                        └── data-quality/readiness warnings
                               └── source-data preview UI
                                      └── nextOffset for pagination
```

## Not in scope

- Owner earnings, commissions, taxes, payout totals and statement generation remain out of scope because this PR is a source-data preview and the accounting rules are not implemented here.
- Changes to backend data selection, authentication or database queries are out of scope because this PR consumes the existing endpoint and does not change it.
- Statement approval, publication, exports and owner-facing access are separate parts of issue #633.

## Verification

- The previous PR head passed GitHub `build` and `SonarCloud Code Analysis` before this race fix was added.
- GitHub `Node.js CI` for the updated head `8bf7456` is queued; the new regression test has not yet been confirmed by CI.
- No local browser/responsive check was performed as part of this review.
