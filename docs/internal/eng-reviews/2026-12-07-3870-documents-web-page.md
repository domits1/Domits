# feat(documents-web): the Documents page under Owner Management

Pull request: to be filled in
Issue: #3870, split PR a2b of the web client, on top of a2a ([2026-12-07-3870-documents-web-components.md](./2026-12-07-3870-documents-web-components.md)) and a1 ([2026-12-03-3870-documents-web-service.md](./2026-12-03-3870-documents-web-service.md), #4149)
Reviewed: working tree on `3870-documents-web-page`, against `3870-documents-web` `4b3639d5f`, untracked files included, units 3 to 5
Result: 0 blocking; 1 P4 fixed, 4 P4 accepted, 2 in the appendix

**Merge order: a2b must not merge before the list route (`GET ?action=list`, [2026-12-03-3870-documents-list.md](./2026-12-03-3870-documents-list.md)) is merged and deployed, with its API Gateway method.** Without it the page shows the generic error to every host.

## What changed

```
/hostdashboard/owners  ── OwnerManagementLayout ── tabs: Owners | Statements | Documents (new)
                                                             │
                                          route owners/documents (static, wins over owners/:id)
                                                             ▼
HostDocuments (pages/HostDocuments.js)
  Promise.allSettled ─┬─ listDocuments()                    rejected ──▶ error (401/403 texts, Retry otherwise)
                      ├─ listOwners()                       rejected or not a list ─┐
                      └─ fetchHostPropertySelectOptions()   rejected or not a list ─┴▶ [] + warning
                                                             │
  formatDate = useMemo(utcDateFormatter(activeLanguage))     │
                      buildNameLookups ─▶ filterDocuments / countDocumentsByTab (a1)
                                                             ▼
  no documents ──▶ empty        DocumentFilters (a2a)
  nothing matches ──▶ no results + Clear filters (resets the tab too)
  otherwise ──▶ tabpanel ─▶ grid of DocumentCard (a2a), one column up to 768px
```

- `HostDocuments.scss`: cards in an `auto-fill` grid of at least 18rem on desktop, one column on mobile.
- `.github/workflows/deploy-direct-booking-sites.yml` passes `REACT_APP_DOCUMENTS_API_URL` from `vars.*` and warns when it is empty, next to `REACT_APP_PROPERTY_OWNERS_API_URL`. Nothing else in that file changed.
- The texts are the a2a translations. **The nl, de and es texts are drafts** for a native speaker to review.

Decisions (2026-12-03/04):

- **Documents is a third tab under Owner Management**, a child route `owners/documents`.
- **One `listDocuments()` without filters**; owners and properties load in parallel, as `SetSharesModal` does. Filtering stays on the client (a1).
- **Owners or properties failing does not fail the page.** The documents show with "Unknown owner" / "Unknown property" and a warning. Only a failed document list shows the error.
- **No Open, Download, Archive or Upload yet.** They come with PR b.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentCard.js (first review, line 39) | `utcDateFormatter(language)(version.created_at)` built an `Intl.DateTimeFormat` per card per render, so every keystroke in search rebuilt one per visible document | **Fixed** (2026-12-07): `HostDocuments.js:34` `const formatDate = useMemo(() => utcDateFormatter(activeLanguage), [activeLanguage]);` is passed to the card. Test: "builds the date formatter once for the language, not per card or per filter change"; a mutation back to a formatter per card makes it fail |
| P4 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:7 | `import { utcDateFormatter } from "../../hostowners/components/SetSharesModal";` takes a date helper from a modal component; the page also reuses `canRetryLoad` and `loadErrorText` from `hostowners/utils/ownerText.js` | Accepted: moving `utcDateFormatter` to `hostowners/utils/utcDate.js` is a refactor of its own |
| P4 (8/10) | frontend/web/src/features/hostdashboard/hostdocuments/styles/HostDocuments.scss:28, 43, 52, 204 | `.host-documents-message`, `-warning`, `-button`, `-status` repeat `.host-owners-message` (HostOwners.scss:22), `-shares-warning` (:401), `-button` (:37), `-status` (:123) | Accepted: shared owner-management partials are a refactor of their own |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostowners/utils/ownerText.js:44 | `NOT_RETRYABLE_STATUSES` includes 400 and 404 for owner-detail reasons; the documents page reuses `canRetryLoad` (HostDocuments.js:118), so a 404, for example an API Gateway route not deployed, shows the generic error without Retry | Accepted: Retry cannot fix a 400 or 404 |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:36 | `loadDocuments` has no unmounted or stale-load guard, unlike `SetSharesModal` (`isMounted`) | Accepted: Retry exists only in the error state, so loads cannot overlap, and React 18 ignores a state update after unmount |

Appendix (confidence 3-4):

- (4/10) `documentFilters.js:18` keys property titles by the raw `option.value`, while `shareRules.js:159` trims it for the select. A property id with surrounding spaces would show a filter option that matches no link. No such id was found; unverified.
- (4/10) `HostDocuments.js:90` shows "No documents match your search and filters." when only the open tab is empty. Clear filters also resets the tab, so the way out works.

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Document list | 401 / 403 | HostDocuments.test.js translated error, no Retry | `loadErrorText` | Signed-out or hosts-only text, no Retry |
| Document list | 500, network, missing `REACT_APP_DOCUMENTS_API_URL` | translated error, Retry loads again | `canRetryLoad` | "We could not load your documents. Please try again." and Retry |
| Document list | The list route not deployed yet | none; see the merge order above | 404 or 403 from API Gateway | The generic or hosts-only error |
| Owners | `listOwners` rejects or returns no list | owners fail, unreadable owners | `[]` plus warning | Cards with "Unknown owner" and the warning |
| Properties | Listings fail | properties fail | `[]` plus warning | Cards with "Unknown property" and the warning |
| Filters | Nothing matches | no results with Clear filters | Clear filters resets everything | Message and a button |
| Route | `owners/documents` read as an owner id | hostOwnerDetailRoute.test.jsx | Static segment ranks above `:id` | The Documents page |
| Build | The variable missing in the direct-booking build | none (workflow) | Warning loop | `::warning::REACT_APP_DOCUMENTS_API_URL is not set.` in CI; the page then shows the generic error with Retry |

## Checks

- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) cards rendered without applying the tab (1 test fails)
  - c) the whole page fails when `listOwners` rejects (1)
  - d) the Documents tab dropped from the layout (3)
  - the P4 fix undone, a formatter per card (1)
- New tests: `HostDocuments.test.js` 18, `OwnerManagementLayout.test.js` 3, `hostOwnerDetailRoute.test.jsx` +1.
- `hostdocuments`, `hostowners`, `onboardinghub` and `Pages2`, serially with `--runInBand`, with a2a and a2b: 26 suites, 678 tests pass.
- Prettier: the new files are clean. `mainDashboardHost.js`, `OwnerManagementLayout.js` and `hostOwnerDetailRoute.test.jsx` already failed Prettier on the base (CRLF and older lines); the added lines are formatted and no other line was reformatted.

## What already exists

- Loading, error and Retry follow `HostOwners.js` and reuse `loadErrorText` and `canRetryLoad`.
- The parallel owners and properties load follows `SetSharesModal.js`; dates use its `utcDateFormatter`.
- The loader is `PulseBarsLoader`; the navigation tab copies the existing `NavLink` pattern of the layout.

## Not in scope

- Open, download, archive and upload: PR b and later.
- The native-speaker review of nl, de and es: before merge, outside this PR.
- Moving shared helpers and styles out of `hostowners`: a refactor of its own.
- A live check against the deployed list route: after the list route is deployed, before a2b merges.
