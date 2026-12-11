# feat(documents-web): upload form on the Documents page

Pull request: not opened yet
Issue: #3870, split PR b2b of the web client, on top of b2a ([2026-12-10-3870-documents-web-upload-service.md](./2026-12-10-3870-documents-web-upload-service.md), #4250)
Reviewed: working tree on `3870-documents-web-upload-form`, against `origin/acceptance` `78d243514`, untracked files included
Result: 0 blocking; 3 P3 fixed; 3 P4 accepted; 2 in the appendix

b2b is the first caller of `validateUploadForm`, `buildCreatePayload`, `getUploadUrl`, `uploadFile` and `createDocument` from #4250.

## What changed

```
"Upload document" (page header, only when the page is ready)
        │
        ▼
DocumentUploadModal ── submit ─▶ validateUploadForm(values)
        │                          errors ─▶ field errors, focus the first invalid field, no request
        ▼
   stored key? ── no ──▶ "Uploading…"
        │                  getUploadUrl(uploadTypeOf(file), file.size)
        │                  uploadFile(uploadUrl, file, uploadTypeOf(file))
        │                  keep the key
        ▼ yes
   "Saving…"  createDocument(buildCreatePayload(values, { key, file }))
        │
        ▼
   onSaved ─▶ the page closes the modal, focuses the button
              and reloads only listDocuments() (no full-page loader, filters kept)
                 ok   ─▶ the new list
                 fail ─▶ the old list and a warning (role="status")

Errors, by status:
  getUploadUrl  400           ─▶ under the file field: the server message (or uploadFailed); file focused
                401 / 403     ─▶ accessErrorText
                other/network ─▶ uploadFailed
  uploadFile    403           ─▶ uploadExpired; no key was stored, so the retry asks for a new link
                other/network ─▶ uploadFailed
  createDocument 400          ─▶ the server message (or uploadAgain)  ┐
                409           ─▶ alreadySaved ("may already be saved") │ the key is kept:
                401 / 403     ─▶ accessErrorText                      │ the retry only saves
                other         ─▶ saveFailed                           ┘
Choosing a file (again) clears the key, so the next submit uploads.
```

- `components/DocumentUploadModal.js` (new): the OwnerFormModal structure: overlay, `<dialog open aria-modal aria-labelledby>`, `<form noValidate>`, `aria-invalid` and `aria-describedby`, a server error in `role="alert"`, Escape, Cancel and × do nothing while busy. `accept` and the help text are built from `DOCUMENT_UPLOAD_TYPES`, `DOCUMENT_EXTENSION_ALIASES` and `MAX_DOCUMENT_BYTES`. File and category always carry the "(required)" marker; the expiration date carries it when the category is in `CATEGORIES_REQUIRING_EXPIRATION_DATE`. Owners through `selectableOwners` and `ownerName`, properties through `propertyChoices`. It imports `hostowners/styles/HostOwners.scss` and uses the host-owners modal, form, field, error and button classes.
- `utils/documentUploadText.js` (new): the status-to-text mapping above.
- `pages/HostDocuments.js`: a header row with the button, the modal, the reload without the loader, guarded against an older reload answering last.
- `content/{en,nl,de,es}.json`: 37 keys under `hostDocuments.upload`. nl, de and es are drafts.
- `styles/HostDocuments.scss`: only the documents-specific rules: the header row, the required marker, the file help, and full-width buttons under 768 px (the header button, and the modal buttons scoped by `.host-documents-upload-modal`, so the owners modals are unchanged).

Decisions (2026-12-11):

- **Map by status**, never by matching the English server text. The one place a status is not enough is a 400 from create, which shows the server message, as `saveErrorText` does.
- **A getUploadUrl 400 is shown under the file field**. Every upload-url 400 is about the file (type, size, empty, `fileSize`), and the client rules have already passed by then, so the only text available is the server's.
- **The key is kept after a successful PUT**, also after any failed create. Only choosing a file again clears it.
- **The modal reuses the host-owners styles** instead of copying them. Every selector in the compiled `HostOwners.scss` (109) starts with a `.host-owner…` class, so importing it on the Documents page styles nothing outside the modal.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (9/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentUploadText.js:23-24 | A 409 showed "already saved", but the backend also answers 409 when the document was **not** saved: `backend/functions/documents/data/documentRepository.js:137-138` `if (isDsqlConflict(error)) { throw new ConflictException(CONCURRENT_CHANGE_MESSAGE); }` | Fixed (decision 2026-12-11, option C): one text, still by status, true in both cases: "This file may already be saved. Close and reload the list; if it is not there, upload it again." in en, drafts in nl, de and es |
| P3 (9/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentUploadText.js:20-21 | Every 400 from create cleared the key (`clearsUpload: true`), also for `LINK_NOT_FOUND_MESSAGE` (`backend/functions/documents/business/service/documentService.js:29`), where the stored file is fine: the retry uploaded again and left the first object in storage | Fixed (decision 2026-12-11): a 400 keeps the key, so a retry after fixing a link only saves. After "The file was not found", choosing the file again uploads it. Tests for both, and mutation g |
| P3 (10/10) | frontend/web/src/features/hostdashboard/hostdocuments/styles/HostDocuments.scss | About 170 lines repeated `hostowners/styles/HostOwners.scss:295-440` under other selectors | Fixed (decision 2026-12-11): the modal uses the host-owners classes; `HostDocuments.scss` keeps 24 documents-specific lines |
| P4 (9/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentUploadModal.js:280-285 | `<dialog … open aria-modal="true">` without a focus trap: Tab reaches the page behind the overlay | Accepted (decision 2026-12-11): the same as `OwnerFormModal.js:153` |
| P4 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentUploadText.js:10, 21 | A 400 shows `error.serverMessage`, which is English, also in nl, de and es | Accepted (decision 2026-12-11): the same as the owners forms (`saveErrorText`) |
| P4 (8/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentUploadText.js:6 | `hasServerMessage` repeats `hostowners/utils/ownerText.js:29` and `:54` | Accepted (decision 2026-12-11) |

Appendix (confidence 3-4):

- (4/10) `fileUploadFailure` reads every PUT 403 as an expired link. S3 also answers 403 when the type or the size differs from the signature; both calls use `uploadTypeOf(file)` and the same file, so this should not happen.
- (3/10) The change is about 1,120 added lines of code against a target of about 800, plus this record: tests 490, texts 180, modal and mapping 370, page 66, styles 24.

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Submit | Invalid form | "shows the errors, focuses … calls nothing" | No request | Field errors, focus on the first |
| getUploadUrl | 400 (type, size, empty) | "shows a refused upload link under the file field" | Field error | The server message under the file |
| getUploadUrl | 401, 403, 500 | translated-text cases | `accessErrorText` / `uploadFailed` | A translated alert |
| uploadFile | Link expired (403) | "an expired upload link says so" | No key stored | "The upload link expired. Try again."; the retry asks for a new link |
| uploadFile | Network or CORS | "generic upload error" cases | `uploadFailed` | A translated alert |
| uploadFile | The PUT never answers | none | none (b2a appendix) | "Uploading…" with Cancel and Escape disabled: the user must reload the page |
| createDocument | 500 or unreadable 201 | "retry saves again with the same key" | Key kept | `saveFailed`; the retry only saves, or gets 409 |
| createDocument | 400 link not found | "a save refused with 400 … keeps the key" | Key kept | The server message; the retry only saves |
| createDocument | 400 file not found | "choosing the file again after a save refused with 400" | Key kept until a file is chosen | "The file was not found. Upload it again."; choosing the file uploads it |
| createDocument | 409 already saved or a concurrent change | translated-text case | `alreadySaved` | "This file may already be saved…", true in both cases |
| Page reload after save | `listDocuments` fails | "keeps the old list with a warning" | Old list kept | The reload warning |
| Page reload after save | Two saves, the older reload answers last | none | `reloadRequestRef` drops it | Nothing |

The PUT that never answers leaves the form busy with no way to close it. Cause: b2a's appendix finding (no timeout on `uploadFile`). The modal makes it visible: Cancel and Escape are off while busy, and the user must reload the page. Not critical (the user can still leave), but it is the weakest path.

## Checks

- Tests written first and seen failing: the modal suite failed on the missing module; the page suite failed 4 tests (no button).
- `hostdocuments` and `hostowners`, serially with `--runInBand`: 27 suites with 756 tests before, 28 suites with 787 tests after, all passing. New: 25 modal tests, 6 page tests. `documentTranslations.test.js` passes with the new keys.
- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) submit without validating (1 test fails);
  - b) the key not kept, so a create retry uploads again (2);
  - c) the PUT with `file.type` instead of the signed type (1);
  - d) the list not reloaded after saving (2);
  - e) Escape closes while busy (1);
  - f) archived owners offered (1);
  - g) a 400 from create clears the key (1).
- Prettier: the JS and SCSS files are clean. The four content files keep their existing `JSON.stringify` layout; Prettier already flags them on `acceptance`.
- ESLint: no errors and no warnings in the changed JS files. `HostDocuments.scss` compiles with `sass`.
- Line endings: each file keeps CRLF in the working tree (LF in the index, `core.autocrlf=true`).
- Size: `git diff --stat origin/acceptance` 7 files, +356 −10; untracked 764 lines of code and this record.

## Live check after merge

Run against the deployed documents API and the acceptance web app:

1. Upload a PDF with a category and a title. It appears in the list without the full-page loader and opens.
2. Upload a `.docx` from a machine where the browser gives it no type, if one is available (Windows without Office). Check in the network tab that upload-url and the PUT both carry `application/vnd.openxmlformats-officedocument.wordprocessingml.document`.
3. Upload a JPG (`.jpg` and `.jpeg`).
4. Choose Agreements & Contracts without an expiration date. The form refuses it and sends nothing.
5. Choose a 6 MB file. The form refuses it and sends nothing.
6. With an owner filter set, upload a document linked to that owner. The filter stays and the new document shows.
7. At 320 px wide, the fields stack and the modal buttons are full width; the owners modals look as before.

## What already exists

- The modal follows `OwnerFormModal` (structure, focus, Escape, errors) and its styles, and reuses `propertyChoices` and `selectableOwners` from `shareRules.js`, `ownerName`, `fillTemplate`, `accessErrorText` and `isConflictError` from `ownerText.js`.
- Validation and the payload are #4250's `validateUploadForm`, `uploadTypeOf` and `buildCreatePayload`, unchanged.
- The page warning reuses `.host-documents-warning`; the header button reuses `.host-documents-button`.

## Not in scope

- Upload progress and a timeout on the PUT: b2a decisions.
- Several properties or owners per document: one of each, as decided in b2a.
- Removing files that were uploaded but never saved: the backend todo in [documents.md](../apis/documents/documents.md#todo--improvements).
- A focus trap for the host-owners and host-documents modals: accepted above.
