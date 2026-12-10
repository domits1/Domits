# feat(documents-web): upload rules and the upload-url, PUT and create calls

Pull request: (to be opened)
Issue: #3870, split PR b2a of the web client, on top of b1 ([2026-12-09-3870-documents-web-open.md](./2026-12-09-3870-documents-web-open.md), #4236)
Reviewed: working tree on `3870-documents-web-upload`, against `3870-documents-web-open` `0930e6f59`, untracked files included
Result: 0 blocking; 1 P3 accepted; 4 P4 accepted, 3 in the appendix

**Nothing calls these functions yet.** b2a adds the rules and the three service calls with their tests. PR b2b adds the upload form on the Documents page (`DocumentUploadModal`, the "Upload document" button in `HostDocuments.js`, the texts in four languages and the styles), and is the first caller.

## What changed

```
form values ─▶ validateUploadForm(values) ─▶ { field: errorKey }      (empty object = valid)
                 file            validateUploadFile ─▶ required | typeNotAllowed | empty | tooLarge
                                 then the trimmed name, 1 to 255 ─▶ invalidFileName
                 category        required | invalidCategory
                 title           tooLong (trimmed, counted in code points)
                 description     tooLong
                 issueDate       invalidDate (dateInputToUtcMidnight)
                 expirationDate  required (agreements_contracts) | invalidDate | beforeIssueDate

file ─▶ uploadTypeOf(file)
          file.type allowed                ─▶ file.type
          file.type ""                     ─▶ the type of the extension (jpeg = jpg), or null
          any other type                   ─▶ null

getUploadUrl(type, size) ─▶ GET ?action=upload-url&fileType&fileSize
                              uploadUrl https string and key non-empty string ─▶ { uploadUrl, key }
                              otherwise ─▶ "unreadable response"
uploadFile(uploadUrl, file, type) ─▶ PUT uploadUrl, headers { Content-Type: type } only, body file
                              2xx ─▶ done      other ─▶ DocumentApiError(status, serverMessage null)
                              network error ─▶ passed on unchanged
buildCreatePayload(values, { key, file }) ─▶ key, file_name, category, the filled-in optional fields, links
createDocument(payload) ─▶ POST ?action=create ─▶ payload.document (an object with an id), otherwise "unreadable"
```

- `documentConstants.js`:
  - `DOCUMENT_UPLOAD_TYPES` and `MAX_DOCUMENT_BYTES`, copied from `ALLOWED_DOCUMENT_TYPES` and `MAX_DOCUMENT_BYTES` in `backend/functions/documents/business/validation/uploadValidator.js`;
  - `MAX_TITLE_LENGTH`, `MAX_FILE_NAME_LENGTH` and `MAX_DESCRIPTION_LENGTH`, copied from `backend/functions/documents/util/constant/documentConstants.js`;
  - `DOCUMENT_EXTENSION_ALIASES` (`jpeg` → `jpg`), from the upload-url contract ("JPG covers both `.jpg` and `.jpeg` files").
- `documentConstants.test.js` reads each copied value from the backend source and compares it, as it already did for the categories. `MAX_DOCUMENT_BYTES` is written `5 * 1024 * 1024` in the backend: the test evaluates the product and fails with "`<name>` was not found in `<file>`" when the declaration is missing, or with "is not a product of whole numbers" when it changes form.
- `documentUploadRules.js` (new): `uploadTypeOf`, `validateUploadFile`, `validateUploadForm`, `buildCreatePayload`.
- `documentService.js`: `getUploadUrl`, `uploadFile`, `createDocument`. Upload-url and create go through the shared `createLambdaApiRequest`; the PUT is a plain `fetch`, without the sign-in.

Decisions (2026-12-10):

- **Copied constants with drift tests**, not hardcoded values: the web build cannot import from `backend/`, and the drift test fails the web suite when the backend changes.
- **The extension fallback** for an empty `file.type`, case-insensitive, with `jpeg` as `jpg`. Some browsers give no type for `.doc` and `.docx` on a computer without Office.
- **One optional property and one optional owner**, from the lists the page already loads. The owner id is sent in lower case, as the contract requires.
- **Archived owners are not offered** in the form (b2b, `selectableOwners`), as in SetSharesModal.
- **No progress bar**; the form will show an "Uploading…" state (b2b).
- **Dates** are UTC midnight of the chosen day, through `dateInputToUtcMidnight`, the rule the cards and the status tabs already use.
- **Title and description are trimmed** before they are counted and sent. The backend trims the title itself and keeps the description as sent; a trimmed description is never longer than the raw one.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (7/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentUploadRules.js:122, 128 | `issue_date: timestampOf(values.issueDate)` is `null` for an invalid date, and `.filter(([, value]) => value !== null)` drops it: `buildCreatePayload` leaves out an invalid date without telling. Safe only when the caller ran `validateUploadForm` first | Accepted (decision 2026-12-10): the function stays pure. b2b adds a test that the form never builds a payload while `validateUploadForm` returns errors |
| P4 (8/10) | frontend/web/src/features/hostdashboard/hostdocuments/services/documentService.js:43, 51, 61, 79 | `throw new DocumentApiError(UNREADABLE_MESSAGE, { status: null, serverMessage: null });` now appears four times | Accepted for now (decision 2026-12-10): no refactor in this PR |
| P4 (6/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentUploadRules.js:96-97 | Title and description are checked for length only. The backend also refuses control characters (`backend/functions/documents/business/validation/documentValidator.js:102` `containsControlCharacter(title)`, `:115` for the description, tabs and line breaks allowed). Such a value reaches the server and answers 400 with an English message | Accepted: a text input cannot hold them and a textarea only adds line breaks, which are allowed; b2b shows the server message on 400 |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/services/documentService.js:56, 66 | `getUploadUrl(fileType, fileSize)` and `uploadFile(uploadUrl, file, fileType)` take the type separately, so a caller can sign one type and PUT another. For a file with an empty `file.type`, passing `file.type` gives 400 at upload-url; passing different types gives 403 at S3 | Accepted as specified: b2b passes `uploadTypeOf(file)` to both and `file.size`, with a test |
| P4 (5/10) | frontend/web/src/features/hostdashboard/hostdocuments/utils/documentConstants.js, `DOCUMENT_EXTENSION_ALIASES` | `{ jpeg: "jpg" }` has no constant in the backend to drift-test against; it comes from a sentence in the upload-url contract | Accepted (decision 2026-12-10). The constants test checks that every alias maps to an allowed extension |

Appendix (confidence 3-4):

- (4/10) `uploadFile` has no timeout (`documentService.js:67`, `await fetch(uploadUrl, …)`). A PUT that hangs keeps the form busy; `uploadTaskAttachment` behaves the same.
- (3/10) `fileNameError` checks only the length. The backend `readFileName` (`documentValidator.js:77`) also refuses `/`, `\` and control characters, which browsers do not put in `File.name`; unverified per browser.
- (3/10) `isFilledIn` and `filledInText` repeat what `normalizeFieldValue` in `hostowners/utils/ownerFormRules.js` and `isBlank` in `shareRules.js` do for owners. A shared text helper is a refactor across two features.

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees (b2b) |
|---|---|---|---|---|
| getUploadUrl | 400 type, size or empty file | "keeps the status and the server message" | `DocumentApiError` with the status | Mostly prevented by `validateUploadFile` before the request |
| getUploadUrl | No `uploadUrl`, an `http:` link or no `key` | 6 unreadable cases | "unreadable response" | The generic upload error |
| getUploadUrl / createDocument | Signed out | "refuses to call the API without a signed-in session" | 401, no request | The signed-out text |
| uploadFile | The link expired after 5 minutes, or the type or size differs from the signature | 403 case | `DocumentApiError` status 403, `serverMessage` null | To be written in b2b: "try again", with a new link |
| uploadFile | Network failure or CORS | "passes a network failure on unchanged" | The `TypeError` reaches the caller | The generic upload error |
| uploadFile | The PUT never answers | none (appendix) | none | A busy form; the user can close it |
| createDocument | 400 "The file was not found", 409 already saved or a concurrent change | 400 and 409 cases | `DocumentApiError` with the status and the message | b2b maps by status; a retry reuses the key |
| createDocument | 201 without a readable document | 5 unreadable cases | "unreadable response" | The generic error; the list reload shows whether it was saved |
| buildCreatePayload | Called with an invalid date | none | The date is left out (P3 above) | Nothing, unless b2b validates first |

## Checks

- Tests written first, each step seen failing before the implementation:
  - the constants drift tests (5 fail: the types, the size and the three lengths);
  - the rules (the suite fails on the missing module);
  - the service (24 fail, `is not a function`).
- `hostdocuments` and `hostowners`, serially with `--runInBand`: 26 suites with 661 tests before, 27 suites with 756 tests after, all passing. New: 5 constants tests, 66 rules tests, 24 service tests.
- Mutations, each restored byte for byte and checked with SHA-256, each caught:
  - a) no `Content-Type` on the PUT (1 test fails);
  - b) a non-2xx PUT treated as success (3);
  - c) a date sent as the input string (1);
  - d) the expiration-required check skipped (2);
  - e) the size check `>=` instead of `>` (1);
  - f) the extension fallback removed (8);
  - g) the `MAX_DOCUMENT_BYTES` regex broken to `(\d+)` (1, "was not found").
- Mutation a first crashed Jest with an out-of-memory error: a failing `toEqual` on options that held a jsdom `File` builds a huge diff. The test now checks the option keys, the method, the headers and `toBe(file)` separately, and fails cleanly.
- Prettier: every changed and new file is clean, with LF line endings, like the base and `.prettierrc` (`endOfLine: lf`).
- ESLint: no errors. The one warning is the existing `no-script-url` in `documentService.test.js`, accepted in b1.

## What already exists

- `createLambdaApiRequest`, `DocumentApiError` and `isHttpsUrl` for upload-url and create, as for list and view-url.
- The PUT follows `uploadTaskAttachment` in `services/taskService.js` (`Content-Type` from the type, the file as the body, `ok` checked), without the tasks API and with a status on the error.
- `dateInputToUtcMidnight` from `hostowners/utils/utcDate.js`, also used by SetSharesModal.
- Error keys per field follow `validateOwnerChanges` in `ownerFormRules.js`.
- The drift test extends `documentConstants.test.js`, which already mirrors the categories and the link types.

## Not in scope

- The form, the button, the texts in en, nl, de and es and the styles: PR b2b.
- Upload progress: no upload in the web app shows progress, and `fetch` cannot report it; at most 5 MB.
- Several properties or owners per document: the backend accepts up to 20 links; the form offers one of each for now.
- Files uploaded but never saved stay in storage: a backend todo in [documents.md](../apis/documents/documents.md#todo--improvements).
- A live check against the deployed upload-url and create routes: with b2b, before merge.
