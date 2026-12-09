# feat(documents-web): Open and Download on the document cards

Pull request: (to be opened)
Issue: #3870, split PR b1 of the web client, on top of a2b ([2026-12-07-3870-documents-web-page.md](./2026-12-07-3870-documents-web-page.md), #4212)
Reviewed: working tree on `3870-documents-web-open`, against `3870-documents-web-route` `cb04486c6`, untracked files included
Result: 0 blocking; 5 P4 accepted, 2 in the appendix

**Merge order: b1 must not merge before #4212 (a2b, which b1 is stacked on) and #4207 (the view-url route, `GET ?action=view-url`, [documents_view_url_format.md](../apis/documents/documents_view_url_format.md)) are merged, and before the view-url route is deployed.** Without the route, every Open and Download shows "We could not get this file. Please try again." (or the not-found text if API Gateway answers 404).

## What changed

```
DocumentCard
  current_version null ──▶ "No file uploaded", no buttons
  current_version set  ──▶ DocumentFileActions (one per card: pendingAction, fileError)

Open      click ─▶ window.open("", "_blank")      (before any await, so pop-up blockers allow it)
                     null ─▶ popupBlocked text, no request
                     tab  ─▶ tab.opener = null
                             getViewUrl(id, "inline")
                               ok    ─▶ tab.location.replace(url)
                               error ─▶ tab.close() + fileErrorText

Download  click ─▶ getViewUrl(id, "attachment")
                     ok    ─▶ window.location.assign(url)   (S3 answers Content-Disposition: attachment; the page stays)
                     error ─▶ fileErrorText

getViewUrl ─▶ GET ?action=view-url&id&disposition (the shared createLambdaApiRequest)
              url must be an https string (isHttpsUrl), otherwise "unreadable response"

fileErrorText  404 ─▶ fileNotFound     401/403 ─▶ errorSignedOut / errorForbidden     else ─▶ fileError
               (never the server message, which is English only)
```

- `lambdaApiRequest.js` exports `isHttpsUrl`; `ownerText.js` exports `accessErrorText`. These are export-only changes.
- `documentConstants.js`: `DOCUMENT_DISPOSITIONS` (`inline`, `attachment`), from the API contract.
- `HostDocuments.scss`:
  - an actions row whose buttons wrap (`flex-wrap`, `flex: 1 1 auto`), so two buttons sit side by side on desktop and stack at 320px;
  - `.host-documents-button-secondary`, following `.host-owners-button-secondary`, with a disabled state;
  - a card error style.
- Texts: 10 new `hostDocuments` keys in en, nl, de and es. **The nl, de and es texts are drafts** for a native speaker to review.

Decisions (2026-12-09):

- **Open pre-opens the tab** synchronously and fills it after the request. `noopener` is not passed, because with it `window.open` returns `null` and the tab cannot be filled. `tab.opener = null` right after opening gives the same protection.
- **Download navigates the page** with `location.assign`, as `RemoteLockConfirmModal.js:43` does. The `download` attribute is ignored for cross-origin S3 links, and `Content-Disposition: attachment` keeps the page in place.
- **No buttons without a current version**: the route would answer 404 "This document has no file to open." The card says "No file uploaded" instead of showing buttons that can never work.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentFileActions.js:47 | `(url) => window.location.assign(url)`: the view-url route does not check that the file is still in S3 (contract, "Rows 5 and 6 do not check that the file is still in storage"). For a missing file, Download sends the page to an S3 error page and the host leaves the Documents page | Accepted: nothing in the API deletes files yet. Revisit when archive or delete removes files |
| P4 (8/10) | frontend/web/src/content/{nl,de,es}.json, `hostDocuments` | The 10 new nl, de and es texts are drafts | Accepted: native-speaker review before merge, as for a2a and a2b |
| P4 (6/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentFileActions.js:31, 41 | `window.open("", "_blank")` shows an empty tab while the link loads; on failure it closes again (`() => tab.close()`) and the error shows on the card | Accepted: the alternative, a second "Open file" click on a link that expires after 5 minutes, is worse |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/styles/HostDocuments.scss:240-243 | `.host-documents-card-error` uses `border-left: 3px solid $muted` and `color: $text`, not red. The only error colour, `$host-owners-error: #c0392b`, is local to `HostOwners.scss:3`, and a second hex would be a hardcoded value | Accepted: a shared error token in `styles/sass/_variables.scss` is a refactor of its own. `role="alert"` and bold text still mark it |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/services/documentService.test.js:173 | `["a javascript: url", { url: "javascript:alert(1)" }]` raises the ESLint warning `no-script-url` | Accepted: the input is the point of the test |

Appendix (confidence 3-4):

- (4/10) `DocumentFileActions.js` has no unmounted guard. A host who leaves the page while a link loads triggers a state update after unmount, which React 18 ignores; for Open, the tab is still filled.
- (3/10) `labelValues = { title: title ?? "" }` makes the accessible name "Open" for a document without a title. Create requires a title, so no such document was found; unverified.

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Open | Pop-up blocked (`window.open` returns `null`) | DocumentFileActions "says the browser blocked the tab…" | No request; card error | "Your browser blocked the new tab. Allow pop-ups for this site, or use Download." |
| Open / Download | 404, the document archived since the list loaded, or no file | "shows the text for a 404…"; fileErrorText 404 | `fileNotFound`; the tab closes | "This file is no longer available. Reload the page to see your current documents." |
| Open / Download | 401 / 403 | text tests for 401 and 403 | `accessErrorText` | Signed-out or hosts-only text |
| Open / Download | 500, network, view-url route not deployed | "closes the tab and shows the error…"; 500 text | `fileError`; the tab closes | "We could not get this file. Please try again." |
| Response | No `url`, or an `http:` or `javascript:` url | documentService unreadable tests | `isHttpsUrl`, `DocumentApiError` | The generic file error; the browser goes nowhere |
| Download | The file is missing in S3 | none (P4 above) | none | An S3 error page in place of the Documents page |
| Busy | A second click while a link loads | busy tests | Both buttons disabled, with an "Opening…" / "Downloading…" label | Disabled buttons on that card only (page test) |

## Checks

- Tests written first, each step seen failing before the implementation: getViewUrl 10, fileErrorText 8 (the `fileNotFound` and `fileError` texts were added in the same step, so the test cannot pass on `undefined`), DocumentFileActions 12, DocumentCard 2, HostDocuments 1.
- `hostdocuments` and `hostowners`, serially with `--runInBand`: 24 suites with 624 tests before, 26 suites with 657 tests after, all passing. `documentTranslations.test.js` passes unchanged and checks key parity for the new texts.
- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) the tab opened after the await (4 tests fail);
  - b) the https check skipped (2);
  - c) the buttons shown without a current version (1);
  - d) 404 mapped to `fileError` (2).
- Prettier: every changed and new file is clean. The files keep CRLF in the working tree, like the base.
- ESLint: no new errors. `DocumentCard.test.js` keeps its 32 existing `testing-library` errors from the base; the 2 new card tests use `screen`. The one new warning is the `no-script-url` P4 above.

## What already exists

- `getViewUrl` uses the shared `createLambdaApiRequest` and the unreadable-response check of `listDocuments`.
- Busy and error state per action follows `HostOwnerDetail.js` (`pendingAction`, `isBusy`, an alert cleared when an action starts).
- Error texts reuse `accessErrorText` and `isNotFoundError` from `ownerText.js`, and the existing `errorSignedOut` / `errorForbidden` texts.
- Navigation after an await follows `RemoteLockConfirmModal.js`; the tests mock `window.location` the same way.

## Not in scope

- Archive, upload and new versions: PR b2 and later.
- An activity row for opening a document (`DOCUMENT_VIEWED`): deferred in the backend contract.
- A shared error colour token and shared owner-management styles: a refactor of their own.
- The native-speaker review of nl, de and es: before merge, outside this PR.
- A live check against the deployed view-url route: after #4207 is deployed, before b1 merges.
