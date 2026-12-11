# feat(owner-statements): preview financial source data (#633)

Pull request: #4258  
Issue: #633  
Reviewed commit: `9deb20a`  
Result: 1 P2 finding; recommended fix required before merge.

## Scope

Reviewed the nine-file frontend change for architecture, code quality, failure handling, tests and performance. The review covers the Owner Statements source-data preview and the existing API contract it consumes. The backend financial-data endpoint is not changed by this PR.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | `frontend/web/src/features/hostdashboard/hostowners/pages/HostOwnerStatements.js:101-108, 142` | A load-more request captures the owner and period from the current preview, but its response is appended to whichever preview is in the ready state when the request finishes. The preview form remains enabled during pagination because its submit button is disabled only while `previewState.status === "loading"`. If page 2 for owner A is still pending when a new preview for owner B is submitted, the late response for A can be appended to B's results. | Pending. Recommended: associate each preview with a stable query/request key and ignore pagination responses that do not match the currently displayed preview. Add a regression test with a deferred page-2 response. Disabling the form during pagination is a simpler alternative, but it is less robust if another request can replace the preview by another path. |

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
| Load another page | The next-page request fails. | Pagination and retry behavior are not covered by a component test in this PR. | An inline error is shown; the load-more button remains available to retry. |
| Load another page while changing preview | A page request for the previous owner/period finishes after a new preview has loaded. | Not covered. | No query-identity guard exists; the stale page can be appended to the new preview. This is the P2 finding above. |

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

- GitHub `build` check on the reviewed commit: success.
- GitHub `SonarCloud Code Analysis` check on the reviewed commit: success.
- The PR adds component and service tests. No local browser/responsive check was performed as part of this review.
