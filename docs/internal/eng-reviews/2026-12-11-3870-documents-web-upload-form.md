# feat(documents-web): upload form on the Documents page

Pull request: #4256
Issue: #3870, split PR b2b of the web client, on top of b2a ([2026-12-10-3870-documents-web-upload-service.md](./2026-12-10-3870-documents-web-upload-service.md), #4250)
Reviewed: working tree on `3870-documents-web-upload-form`, against `origin/acceptance` `78d243514`, untracked files included
Result: 0 blocking; 3 P3 fixed; 3 P4 accepted; 2 in the appendix
PR review (2026-12-14): 1 blocking and 4 smaller points, all fixed; the eng-review of those fixes has 0 blocking, 1 P3 and 1 P4, both fixed (see [PR review findings](#pr-review-findings-2026-12-14))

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
        │                  uploadFile(uploadUrl, file, uploadTypeOf(file), { signal })
        │                  keep the key
        │                  Cancel, ×, Escape, unmount ─▶ abort, close, no error
        │                  UPLOAD_TIMEOUT_MS          ─▶ abort, idle, uploadFailed, no key
        ▼ yes
   "Saving…"  createDocument(buildCreatePayload(values, { key, file }))
        │      Cancel, ×, Escape do nothing: create may have reached the server
        │
        ▼
   onSaved ─▶ the page closes the modal, focuses the button
              and reloads only listDocuments() (no full-page loader, filters kept)
                 ok   ─▶ the new list
                 401 / 403 ─▶ the old list and "Your document was saved." + accessErrorText
                 other     ─▶ the old list and the reload warning
                 (both in <output>, implicit role "status")

Errors, by status:
  getUploadUrl  400           ─▶ under the file field: the server message (or uploadFailed); file focused
                401 / 403     ─▶ accessErrorText
                other/network ─▶ uploadFailed
  uploadFile    403                   ─▶ uploadExpired; no key was stored, so the retry asks for a new link
                other/network/timeout ─▶ uploadFailed
  createDocument 400          ─▶ the server message (or uploadAgain)  ┐
                409           ─▶ alreadySaved ("may already be saved") │ the key is kept:
                401 / 403     ─▶ accessErrorText                      │ the retry only saves
                other         ─▶ saveFailed                           ┘
Choosing a file (again) clears the key, so the next submit uploads. A click on the file
input empties the input and the form state (file, key, file error), so the form only sends
what the input shows, and the browser reports the same file as a change too.
```

- `components/DocumentUploadModal.js` (new): the OwnerFormModal structure: overlay, `<dialog open aria-modal aria-labelledby>`, `<form noValidate>`, `aria-invalid` and `aria-describedby`, a server error in `role="alert"`; Escape, Cancel and × cancel a running upload and do nothing while saving. `accept` and the help text are built from `DOCUMENT_UPLOAD_TYPES`, `DOCUMENT_EXTENSION_ALIASES` and `MAX_DOCUMENT_BYTES`. File and category always carry the "(required)" marker; the expiration date carries it when the category is in `CATEGORIES_REQUIRING_EXPIRATION_DATE`. Owners through `selectableOwners` and `ownerName`, properties through `propertyChoices`. It imports `hostowners/styles/HostOwners.scss` and uses the host-owners modal, form, field, error and button classes.
- `utils/documentUploadText.js` (new): the status-to-text mapping above.
- `pages/HostDocuments.js`: a header row with the button, the modal, the reload without the loader, guarded against an older reload answering last.
- `content/{en,nl,de,es}.json`: 38 keys under `hostDocuments.upload`. nl, de and es are drafts.
- `styles/HostDocuments.scss`: only the documents-specific rules: the header row, the required marker, the file help, and full-width buttons under 768 px (the header button, and the modal buttons scoped by `.host-documents-upload-modal`, so the owners modals are unchanged).

Decisions (2026-12-11):

- **Map by status**, never by matching the English server text. The one place a status is not enough is a 400 from create, which shows the server message, as `saveErrorText` does.
- **A getUploadUrl 400 is shown under the file field**. Every upload-url 400 is about the file (type, size, empty, `fileSize`), and the client rules have already passed by then, so the only text available is the server's.
- **The key is kept after a successful PUT**, also after any failed create. Only choosing a file again clears it.
- **The modal reuses the host-owners styles** instead of copying them. Every selector in the compiled `HostOwners.scss` (109) starts with a `.host-owner…` class, so importing it on the Documents page styles nothing outside the modal.

## PR review findings (2026-12-14)

karimh01 requested changes on #4256; PuoK24 and EnesVeli raised the same points. All decisions are dated 2026-12-14. Lines are those of the reviewed commit `aecfb701f`.

| Severity | Where | Finding | Decision |
|---|---|---|---|
| Blocking | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentUploadModal.js:115, 294, 321 | An upload that never finishes left the form on "Uploading…" with Cancel, × and Escape off: the host had to reload the page | Fixed: `uploadFile` takes a `signal`. The modal aborts after `UPLOAD_TIMEOUT_MS` (120 s) and shows `uploadFailed`. Cancel, × and Escape abort the upload and close. They stay off while saving, because create may already have reached the server. The timeout and Cancel cover the whole "Uploading…" phase, so also an upload link that never comes. Mutations h, i, j, k, n, o, p |
| Smaller | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentUploadModal.js:252 | After "Upload it again", picking the same file fired no `change` in the browser, so the old key stayed. The test fired `change` by hand and hid this | Fixed: a click on the file input resets its value. The new test picks the file through `userEvent.upload`, which, like a browser, fires no `change` for an unchanged selection. Mutation l |
| Smaller | frontend/web/src/content/en.json:2370 | A 403 on the PUT said the link expired, but S3 also answers 403 when it refuses the link | Fixed: "The upload link was refused or has expired. Try again.", drafts in nl, de and es, same key `uploadExpired` |
| Smaller | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:78 | A reload that failed with 401 or 403 advised to reload the page, which cannot help | Fixed: those two show `accessErrorText` after `upload.saved`; other failures keep the reload warning. Mutation m |
| Smaller (Sonar) | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:161, 166 | `<p role="status">` instead of the element with that role | Fixed: `<output>`, with `display: block` so the layout does not depend on the parent |

Eng-review of these fixes, against the working tree as it was before the two fixes below:

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | frontend/web/src/features/hostdashboard/hostdocuments/components/DocumentUploadModal.js:97 | `event.target.value = "";` empties the input, but the form state keeps the file. If the host then closes the file dialog without choosing, the browser fires no `change`: the input says that no file is chosen, and submit still sends the earlier file | Fixed (decision 2026-12-14): the click also clears the file, the key, the refusal and the file error in the form state. Closing the dialog means choosing the file again. Mutation q |
| P4 (9/10) | frontend/web/src/features/hostdashboard/hostdocuments/pages/HostDocuments.js:162 | `accessErrorText(reloadFailure.error, t) ?? t.upload.reloadWarning`: after a 401 or 403 the text no longer says that the document was saved, so a host may upload it twice | Fixed (decision 2026-12-14): `reloadFailureText` (documentUploadText.js) puts the new text `upload.saved` before the access text, joined with a space. Other failures keep the reload warning. Mutation r |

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

- (4/10, text fixed 2026-12-14) `fileUploadFailure` reads every PUT 403 as an expired link. S3 also answers 403 when the type or the size differs from the signature; both calls use `uploadTypeOf(file)` and the same file, so this should not happen.
- (3/10) The change is about 1,120 added lines of code against a target of about 800, plus this record: tests 490, texts 180, modal and mapping 370, page 66, styles 24.

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Submit | Invalid form | "shows the errors, focuses … calls nothing" | No request | Field errors, focus on the first |
| getUploadUrl | 400 (type, size, empty) | "shows a refused upload link under the file field" | Field error | The server message under the file |
| getUploadUrl | 401, 403, 500 | translated-text cases | `accessErrorText` / `uploadFailed` | A translated alert |
| uploadFile | Link refused or expired (403) | "a refused or expired upload link says so" | No key stored | "The upload link was refused or has expired. Try again."; the retry asks for a new link |
| getUploadUrl | The link never comes | "gives up after the timeout when the upload link never comes" | The timeout ends the wait | `uploadFailed`; Cancel also works meanwhile |
| uploadFile | Network or CORS | "generic upload error" cases | `uploadFailed` | A translated alert |
| uploadFile | The PUT never answers | "gives up after the timeout with the upload error" | Aborted after `UPLOAD_TIMEOUT_MS`, no key stored | `uploadFailed`; the retry asks for a new link. Cancel, × and Escape also work meanwhile |
| uploadFile | Cancel just as the PUT succeeds | "saves nothing when the upload still finishes after Cancel" | Nothing is saved; the file stays in storage (backend todo, see Not in scope) | The form closes |
| createDocument | Create never answers | none | none: Cancel stays off, because the document may already be saved | "Saving…"; the user must reload the page |
| createDocument | 500 or unreadable 201 | "retry saves again with the same key" | Key kept | `saveFailed`; the retry only saves, or gets 409 |
| createDocument | 400 link not found | "a save refused with 400 … keeps the key" | Key kept | The server message; the retry only saves |
| createDocument | 400 file not found | "choosing the file again after a save refused with 400" | Key kept until a file is chosen | "The file was not found. Upload it again."; choosing the file uploads it |
| createDocument | 409 already saved or a concurrent change | translated-text case | `alreadySaved` | "This file may already be saved…", true in both cases |
| Page reload after save | `listDocuments` fails | "keeps the old list and says why" (401, 403, 500) | Old list kept | 401, 403: "Your document was saved." and the signed-out or hosts-only text; other: the reload warning |
| File input | The host opens the file dialog and closes it without choosing | "a click on the file input drops the chosen file" | The form state is cleared with the input | No file chosen; submit shows the required error and sends nothing |
| Page reload after save | Two saves, the older reload answers last | none | `reloadRequestRef` drops it | Nothing |

The PUT that never answers was the weakest path; the PR review made it blocking and it is fixed. What remains is a create that never answers: the form stays on "Saving…" on purpose. Not critical: the user can reload the page, and the list then shows whether the document was saved.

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
- After the PR review (2026-12-14), tests again written first and seen failing (21 for points 1 and 2, 2 for point 4, 5 for the two eng-review findings). `hostdocuments` and `hostowners` with `--runInBand`: 28 suites, 810 tests, all passing, no act warnings. New: 19 modal tests, 2 service tests, 2 page tests.
- React 18 no longer warns about a state update after unmount, so "removes the modal on Cancel while uploading, without a React warning" guards against any React error, not that one. "saves nothing when the upload still finishes after Cancel" covers the behaviour.
- Mutations a to g run again on the new code, and new ones, each restored byte for byte and checked with SHA-256, each caught. a (1), b (2), c (1), d (4), e (1: Escape closes while saving), f (1), g (1), and:
  - h) no signal passed to `uploadFile` (12);
  - i) no timeout (2);
  - j) Cancel disabled while uploading (5);
  - k) Cancel enabled while saving (1; 3 when the guard in `closeModal` is removed as well);
  - l) the file input not reset on click (4);
  - m) a reload 401 or 403 shows the reload warning (2);
  - n) the timer not cleared after the upload (1);
  - o) no abort on unmount (1);
  - p) the upload link not bound to the timeout (2);
  - q) a click on the file input resets only its value, not the form state (3);
  - r) a reload 401 or 403 without the saved text (2).
- b, l and m ran again after the last two fixes; the other counts are from before them, on code those fixes do not change.
- Whole web suite (2026-12-14, before the last two fixes): 24 tests in 10 files failed in the parallel run, mostly on timeouts. Run serially, 8 tests in 2 files still fail (`HostPayments.test.js`, `panoramaElitePagesPin.test.jsx`). The same 8 fail with the files of `aecfb701f`, so they do not come from this change.
- Prettier: the JS and SCSS files are clean. The four content files keep their existing `JSON.stringify` layout; Prettier already flags them on `acceptance`.
- ESLint: no errors and no warnings in the changed JS files. `HostDocuments.scss` compiles with `sass`.
- Line endings: each file keeps CRLF in the working tree (LF in the index, `core.autocrlf=true`).
- Size: the form itself 10 files, +1,120 −10, and this record. The PR review changes add 13 files, +396 −57, of which 287 added lines of tests, and the update of this record.

## Live check after merge

Run against the deployed documents API and the acceptance web app:

1. Upload a PDF with a category and a title. It appears in the list without the full-page loader and opens.
2. Upload a `.docx` from a machine where the browser gives it no type, if one is available (Windows without Office). Check in the network tab that upload-url and the PUT both carry `application/vnd.openxmlformats-officedocument.wordprocessingml.document`.
3. Upload a JPG (`.jpg` and `.jpeg`).
4. Choose Agreements & Contracts without an expiration date. The form refuses it and sends nothing.
5. Choose a 6 MB file. The form refuses it and sends nothing.
6. With an owner filter set, upload a document linked to that owner. The filter stays and the new document shows.
7. Throttle the network, start an upload and press Cancel during "Uploading…". The form closes, the PUT shows as cancelled in the network tab, and no create request is sent.
8. At 320 px wide, the fields stack and the modal buttons are full width; the owners modals look as before.

## What already exists

- The modal follows `OwnerFormModal` (structure, focus, Escape, errors) and its styles, and reuses `propertyChoices` and `selectableOwners` from `shareRules.js`, `ownerName`, `fillTemplate`, `accessErrorText` and `isConflictError` from `ownerText.js`.
- Validation and the payload are #4250's `validateUploadForm`, `uploadTypeOf` and `buildCreatePayload`, unchanged.
- The page warning reuses `.host-documents-warning`; the header button reuses `.host-documents-button`.

## Not in scope

- Upload progress: b2a decision.
- A timeout on create: the document may already be saved when the wait ends.
- Several properties or owners per document: one of each, as decided in b2a.
- Removing files that were uploaded but never saved: the backend todo in [documents.md](../apis/documents/documents.md#todo--improvements).
- A focus trap for the host-owners and host-documents modals: accepted above.
