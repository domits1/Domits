# feat(documents): view-url link, and expiration date required for agreements

Pull request: to be filled in
Issue: #3870, after the list route ([2026-12-03-3870-documents-list.md](./2026-12-03-3870-documents-list.md))
Reviewed: working tree on `3870-documents-view-url`, against acceptance `397fd4d50`, untracked files included
Result: 0 blocking; 4 P4 reported, 1 in the appendix

## What changed

```
B) POST ?action=create
   validateCreateDocument
     ... issue_date, expiration_date, date order
     ▶ CATEGORIES_REQUIRING_EXPIRATION_DATE.includes(category) && expiration_date null
         ──▶ 400 "expiration_date is required for the category <category>."

A) GET ?action=view-url&id=<uuid>[&disposition=inline|attachment]
   index.js ROUTES.GET["view-url"] ──▶ Controller.getViewUrl ── authorize (Host, Admin)
        ▼
   DocumentService.getViewUrl(hostId, query)
        ├─ validateViewUrlQuery ── unknown params, action, id (UUID_PATTERN), disposition ──▶ 400
        ├─ DocumentRepository.findDocumentWithCurrentVersion
        │     1. Document         { id, host_id, archived_at IS NULL, deleted_at IS NULL }  ── none ──▶ 404
        │     2. Document_Version { id: current_version_id, document_id, host_id }        ── none ──▶ 404
        └─ StorageRepository.createViewUrl(storage_key, file_name, disposition)
              GetObjectCommand { Bucket: DOCUMENTS_BUCKET, Key, ResponseContentDisposition }
              getSignedUrl(expiresIn 300) ──▶ 200 { url }
```

- **B (product rule, confirmed 2026-12-03):**
  - `CATEGORIES_REQUIRING_EXPIRATION_DATE = Object.freeze(["agreements_contracts"])` in `documentConstants.js`, in the form the web drift test parses.
  - The check runs right after the date-order check.
  - The validator and service test fixtures that use `agreements_contracts` now carry an `expiration_date`.
- **A:**
  - New `NotFoundException` (404).
  - `UUID_PATTERN` is exported from `documentValidator.js`.
  - `documentQueryValidator.js` now holds both query validators. Their shared checks (object, unknown parameters, action) are one helper, `assertQueryOf`; the list answers are unchanged.
  - `util/http/contentDisposition.js` builds `<disposition>; filename="<ASCII fallback>"; filename*=UTF-8''<percent-encoded>`.
- **Checksums:** the S3 client now also sets `responseChecksumValidation: "WHEN_REQUIRED"`. Without it the SDK put `x-amz-checksum-mode` into every view link, and the new signing test caught it. The upload link is unchanged; its no-checksum test still passes.
- **No `DOCUMENT_VIEWED` activity row** (decision a, 2026-12-08). Deferred to the route that reads the activity log.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | backend/test/documents/documentQueryValidator.test.js:15, 104 | `viewRefusalOf` repeats `refusalOf` with only the validator changed | Open: accept, or pass the validator to one helper |
| P4 (5/10) | backend/functions/documents/business/validation/documentQueryValidator.js:18 | The `assertQueryOf` extraction for list and the new view-url validator are one change in one file. CLAUDE.md asks for refactoring in its own commit | Open: commit the extraction first (see the commit plan), or accept it in the feature commit |
| P4 (5/10) | backend/functions/documents/business/validation/documentValidator.js:179 | The rule is new for every client of create. Any caller that saves `agreements_contracts` without `expiration_date` now gets `400` | Accepted by the product rule; the only client, the web upload form in PR b, sends the date (`CATEGORIES_REQUIRING_EXPIRATION_DATE` already exists on the web side) |
| P4 (4/10) | backend/functions/documents/data/storageRepository.js:53 | A link signed with the Lambda's temporary credentials stops working when those credentials expire, which can be before the 300 seconds | Accepted: Lambda credentials last hours and are refreshed early; the client asks for a new link per click |

Appendix (confidence 3):

- `docs/internal/apis/documents/documents.md:254` "There is no web client yet." had been stale since a1 (#4149). Updated in this PR to: "The web client is the Documents tab under Owner Management (#4190 and its follow-up PR)."

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Create | `agreements_contracts` without a date | documentValidator.test.js "expiration_date required by category" | 400 before any storage or database call | `expiration_date is required for the category agreements_contracts.` |
| view-url query | Upper-case id, unknown parameter, bad disposition | documentQueryValidator.test.js `validateViewUrlQuery` | 400 before any read | The message of the check |
| Another host's or an archived document | Guessed or stale id | documentRepository.test.js where clauses; documentService.test.js 404 | Both queries scoped to `host_id`; one 404 for every case | `The document was not found.` |
| No current version | A document without a file | documentService.test.js, documentRepository.test.js | No version query, 404 | `This document has no file to open.` |
| Signing | `DOCUMENTS_BUCKET` missing | storageRepository.signing.test.js, controller.test.js | Logged, 500 | The generic message |
| Checksum | The SDK adds a checksum parameter to the link | storageRepository.signing.test.js "carries no checksum parameter" | Client option `responseChecksumValidation` | Nothing; the link works |
| File name | Quote, backslash, non-ASCII, spaces | contentDisposition.test.js | ASCII fallback plus UTF-8 name | The original name in the save dialog |
| File gone from storage | Deleted outside the API | none | None in the API | An S3 error page in the new tab |

## Checks

- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) `host_id` dropped from the document lookup (1 test fails)
  - b) the `archived_at`/`deleted_at` filter dropped (1)
  - c) a link signed when there is no current version (1)
  - d) the `agreements_contracts` check skipped (2)
  - e) `attachment` signed when `inline` was asked (1)
- `npx cross-env TEST=true jest test/documents`: 12 suites, 422 tests pass.
- Full backend suite: 32 suites fail. These are the same 32 as the baseline run on this branch, none of which imports `functions/documents`. The baseline also listed `documentValidator.test.js`, because it ran during B's failing-test step.
- Web drift test `frontend/web/.../documentConstants.test.js` against the changed backend constants: 4 tests pass.
- Prettier: every changed JS file is clean except for its CRLF line endings, which the base files have too.

## What already exists

- The signing client, `readBucketName` and the test credentials of `storageRepository.signing.test.js` are reused, not copied.
- From property-tasks' `getViewUrl`: validate the id before reading, load the record scoped to the host, and sign only a key from that record. Not taken over: its 3600-second lifetime, its inline client and its client-supplied key.
- `UUID_PATTERN` is the owner-link pattern of `documentValidator.js`; `errorResponse` already passes any 4xx through.

## Live check (plan)

After the deploy to acceptance, from the browser as a logged-in host, with one saved document:

| Check | Expected |
|---|---|
| `GET ?action=view-url&id=<document id>` and open the link | `200 { url }`; the file opens in the browser |
| The same with `&disposition=attachment` | The file downloads under its saved file name |
| A file name with a space or a non-ASCII character | The same name in the save dialog |
| A made-up lower-case UUID as `id` | `404` `The document was not found.` |
| The link opened again after 5 minutes | S3 answers `403` (expired) |
| `POST ?action=create` for `agreements_contracts` without `expiration_date` | `400` `expiration_date is required for the category agreements_contracts.` |

## Not in scope

- A `DOCUMENT_VIEWED` activity row: decision a; it belongs with the activity-log route.
- Links to an older version of a document: only the current version can be opened until versions exist.
- The web Open and Download buttons, and the expiration date in the upload form: PR b.
- Mirroring `CATEGORIES_REQUIRING_EXPIRATION_DATE` in the web drift test: a frontend change.
- Restricting the Lambda role to `s3:GetObject` on the bucket: the team-wide role change already noted in documents.md.
