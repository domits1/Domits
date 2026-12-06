# feat(documents-web): documents service, display status and client filters

Pull request: to be filled in
Issue: #3870, split PR a1 of the web client (the list route it calls is D2b, recorded in [2026-12-03-3870-documents-list.md](./2026-12-03-3870-documents-list.md))
Reviewed: working tree on `3870-documents-web`, against acceptance `dccee1e2d`, untracked files included
Result: 0 blocking; 4 P4 accepted

## What changed

```
features/hostdashboard/
  services/lambdaApiRequest.js  (new, shared)
    requireApiUrl ─────────── REACT_APP_… set, absolute https
    createLambdaApiRequest ── URL first, then Auth.currentSession token (raw, no "Bearer")
    LambdaApiError ────────── status, serverMessage
        ▲                                   ▲
        │ refactor, no behaviour change     │ new
  hostowners/services/                hostdocuments/services/
    ownerApiConfig.js                   documentApiConfig.js ── REACT_APP_DOCUMENTS_API_URL
    ownerService.js                     documentService.js
      OwnerApiError                       DocumentApiError
                                          listDocuments({ category, entity_type, entity_id })
                                            GET ?action=list, empty filters left out
                                            ──▶ payload.documents, or an unreadable-response error
                                                    │
                                                    ▼
                                    hostdocuments/utils/
                                      documentStatus.js   displayStatusOf(expirationDate, now)
                                                          UTC days via hostowners/utils/utcDate
                                      documentFilters.js  buildNameLookups, filterDocuments,
                                                          countDocumentsByTab, linkSummaryOf
                                      documentContent.js  resolveDocumentContent(language), en fallback
                                      documentConstants.js
```

- Refactor: the request code of `ownerService.js` moved to `services/lambdaApiRequest.js`. `OwnerApiError` now extends `LambdaApiError` and keeps its name, its messages and every export. `ownerApiConfig.js` keeps its literal `process.env.REACT_APP_PROPERTY_OWNERS_API_URL` read, because CRA inlines only literal reads, and hands the checks to `requireApiUrl`. The hostowners and onboardinghub tests pass with no test file changed.
- New in `hostdocuments/`: `documentApiConfig.js`, `documentService.js`, `documentStatus.js`, `documentFilters.js`, `documentContent.js` and `documentConstants.js`, each with a test file.
- `linkSummaryOf` returns data (`isLinked`, `ownerId`, `ownerName`, `propertyId`, `propertyTitle`, `moreCount`), not text. The "+N more" and "Not linked" wording comes with the translations in a2. A link whose owner or property is not in the lookups keeps its id with a `null` name.
- `countDocumentsByTab` applies search, category, owner and property, but not the open tab, so every tab shows its own count.
- `REACT_APP_DOCUMENTS_API_URL` is set in Amplify and as a GitHub repository variable. Its value is not part of this record.

Decisions taken before the code (2026-12-03):

- **Expiring soon** means within 30 days: `EXPIRING_SOON_DAYS = 30`, from today up to and including today + 30.
- **Days are counted in UTC**, with `hostowners/utils/utcDate.js`, so the time of day of `now` and of the expiration date does not move a document between statuses.
- **Display statuses are mutually exclusive.** Expired is before today, expiring soon runs from today to today + 30, and active is everything else, including a document without an expiration date. The display status is computed on the client and is not the backend `status` field.
- **The categories mirror the 10 backend `DOCUMENT_CATEGORIES` keys** as a frozen constant. `documentConstants.test.js` reads `backend/functions/documents/util/constant/documentConstants.js` and fails when the categories, their order or the link types `property` and `owner` drift from the backend.
- **An expiration date is required for `agreements_contracts`** (`CATEGORIES_REQUIRING_EXPIRATION_DATE`). The upload form in a later PR enforces it.
- **Filtering happens on the client**: search over title, file name, owner name and property title, then category, owner, property, and tab counts.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentStatus.js:1, documentFilters.js:1 | `hostdocuments` imports `hostowners/utils/utcDate` and `hostowners/utils/ownerText.ownerName`, a dependency between two sibling features | Accepted: Documents sits under Owner Management and reuses its date and name rules instead of copying them. Moving both helpers to a shared place is a refactor of its own |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentConstants.test.js:10-13, 20 | The drift test reads the backend file by a relative path and parses it with a regex, so moving or restructuring that file breaks the web tests | Accepted: it fails loudly and names the file. Both web CI workflows check out the whole repository, so the file is there |
| P4 (5/10) | frontend/web/src/features/hostdashboard/services/lambdaApiRequest.js | The shared helper has no test file of its own | Accepted: `ownerService.test.js` and `documentService.test.js` cover its paths: the configuration error, the signed-out session, the server message, the status message and the unreadable response |
| P4 (4/10, unverified) | hostowners page tests ("shows the loader while the owners load" and the HostOwnerDetail loader) | The loader tests timed out on `findByText` in 2 of about 15 parallel runs with the refactor | Accepted as a timing flake: they pass serially and alone, and they mock `listOwners`, so the refactored request code does not run in them. No line can be quoted as the cause |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Configuration | `REACT_APP_DOCUMENTS_API_URL` missing or not https in a build | `documentApiConfig.test.js`, `documentService.test.js` configuration error | Error before the session is read | `REACT_APP_DOCUMENTS_API_URL is not set. Add the documents API URL to the environment.`; the page in a2 decides how to show it |
| Session | The sign-in has expired | `documentService.test.js` no signed-in session | `DocumentApiError` with status `401`, no request sent | `We could not read your sign-in. Please sign in again.` |
| Server refusal | `400`, `403` or `500` from the Lambda | `documentService.test.js` server message, status message | `DocumentApiError` with the status and the server message | The server message, or `The documents request failed with status …` |
| Unexpected body | Not JSON, or no `documents` array | `documentService.test.js` unreadable response | `DocumentApiError` | `The documents service returned an unreadable response.` |
| Late in the day | `now` near midnight, or a different local time zone | `documentStatus.test.js` UTC days, next UTC day | Both dates reduced to the UTC day | The same status for everyone on that UTC day |
| Removed owner or property | A link to an owner or property no longer in the lookups | `documentFilters.test.js` unknown owner or property | Id kept, name `null` | Decided in a2 |

## Checks

- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) a 31-day expiring-soon window (1 test fails)
  - b) a document without an expiration date treated as expired (8)
  - c) the owner filter dropped (2)
  - d) expired documents counted under active (1)
- `hostdocuments`: 6 suites, 76 tests pass.
- `hostowners` and `onboardinghub` with the refactor: 14 suites, 520 tests pass, with no test file changed.
- `hostdocuments`, `hostowners` and `onboardinghub` together, serially: 20 suites, 596 tests pass. In parallel runs, see the flaky loader tests above.
- Prettier: every changed JS file is clean.

## What already exists

- The request flow, the raw access token and the error shape come from `hostowners/services/ownerService.js`. They are extracted and shared, not copied.
- The UTC day arithmetic is `hostowners/utils/utcDate.js` (`DAY_MS`, `todayUtc`), and owner names come from `hostowners/utils/ownerText.js` (`ownerName`).
- The property titles come from the options of `fetchHostPropertySelectOptions` in `src/services/hostPropertyService.js`, which the page in a2 passes to `buildNameLookups`.
- The language fallback to `en` follows `hostowners/utils/ownerContent.js` and `hostintegrations/utils/integrationContent.js`.

## Not in scope

- The page, the routes, the tab under Owner Management, and the translations: a2. `content/*.json` has no `hostDocuments` texts yet, so `resolveDocumentContent` returns `t` as `undefined` until a2 adds them. Its test uses mocked content.
- Upload, download, archive and delete: b and later.
- A live check: a1 has no screen. The first live check of the list from the web comes with a2.
- Moving `utcDate` and `ownerText` to a shared place, which is a refactor of its own.
