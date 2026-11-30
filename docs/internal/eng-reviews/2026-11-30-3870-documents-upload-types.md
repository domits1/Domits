# feat(documents): confirmed upload types and a 401 for a malformed token

Pull request: (to be opened)
Issue: #3870, follow-up to #4077 (the upload-url endpoint)
Reviewed: working tree on `3870-documents-upload-types`, on top of acceptance `dc976b46e`
Result: 0 blocking

## What changed

```
GET ?action=upload-url ──▶ Controller.authorize ──▶ AuthManager ──▶ Cognito GetUser
                                                          │
                     NotAuthorizedException ──────────────┤
                     UserNotFoundException ───────────────┼──▶ 401 Invalid or expired authorization token.
                     InvalidParameterException (new) ─────┤
                     anything else (throttling, outage) ──┴──▶ logged 500
                                                          ▼
                                    UploadService ──▶ uploadValidator
                                                          │ type in PDF, DOC, DOCX, TXT, JPG, PNG
                                                          │ 1 byte to 5 MB (5242880 bytes)
                                                          ▼
                                                    presigned PUT
```

- The accepted types and the limit are the ones product confirmed on 2026-11-30: PDF, DOC, DOCX, TXT, JPG and PNG, in that order, up to 5 MB. Each is still one constant in `uploadValidator.js`, and the refusal messages are still built from them. WEBP, HEIC and XLSX, allowed in #4077, are now refused.
- The tests pin the confirmed values instead of reading them back from the constants: the exact list in order, the exact refusal message, and the boundary at `5242880` and `5242881` bytes.
- A malformed access token answers `401` instead of `500`.
- [documents.md](../apis/documents/documents.md) and [documents_upload_url_format.md](../apis/documents/documents_upload_url_format.md) describe both changes.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P2 (9/10) | backend/functions/documents/auth/authManager.js:8 | A malformed token answered `500`. Cognito `GetUser` throws `InvalidParameterException` ("Value at 'accessToken' failed to satisfy constraint"), which was not in `REFUSED_TOKEN_ERRORS`, so it was passed on as a server failure. Found in a live test on acceptance | Fixed: `InvalidParameterException` added to the set. `GetUser` takes the access token as its only parameter, so the error always means a bad token. `authManager.test.js:51` covers it; removing it from the set makes that test fail (checked). `TooManyRequestsException`, `InternalErrorException` and `TimeoutError` stay server failures |
| P3 (9/10) | backend/test/documents/uploadValidator.test.js:82 | The boundary test computed its sizes from `MAX_DOCUMENT_BYTES`, and the accept test iterated over `ALLOWED_DOCUMENT_TYPES`. Both moved with the constant. Raising the limit by one byte was only caught by accident, through the message regex; replacing a MIME type was not caught at all | Fixed: the confirmed list, the refusal message and the boundary are written out (`:23`, `:32`, `:62`, `:82`) |
| P4 (5/10) | backend/test/documents/uploadValidator.test.js:23 | `CONFIRMED_TYPES` restates `ALLOWED_DOCUMENT_TYPES`, so the next product change touches two places | Accepted. The test exists to check the product decision; a test that reads the constant cannot |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Malformed token | A truncated or corrupted token in the header | `authManager.test.js:51` | `UnauthorizedException` | `401`, signs in again |
| A `.jpeg` file | The browser reports `image/jpeg` | `uploadValidator.test.js` accept test | Stored as `.jpg` | Upload works |
| A file over 5 MB | A scan or photo of 6 MB | `uploadValidator.test.js:82` and the property tests | `BadRequestException` | `400` with the 5 MB message |
| A previously allowed type | A WEBP, HEIC or XLSX file | `uploadValidator.test.js:42` and the two lines after it | `BadRequestException` | `400` naming the six accepted types |

## Checks

- Mutations, each restored byte-identically: accepting `fileSize=0`, raising the limit by one byte, re-allowing `image/webp`, and removing `InvalidParameterException` from `REFUSED_TOKEN_ERRORS` each make a test fail.
- `test/documents`: 5 suites, 90 tests pass.
- Prettier: the changed lines are clean. The working tree is checked out with CRLF (`core.autocrlf=true`), which Prettier reports for every file.

## What already exists

- The error mapping in `authManager.js` is the one `property-owners` and `property-tasks` use; only the documents Lambda changes here.

## Not in scope

- `GetUser` can also fail because of the user's own state (a required password reset, an unconfirmed user). Those still answer `500`. Not seen in a test; the error names come from the AWS documentation, not from this repository, so this is unverified.
- Some browsers report an empty `File.type` for `.doc` on a machine without Word. The server then refuses the file with `400`. There is no web client yet; the client has to handle it when it is built.
- `uploadValidator.js:25` is longer than the 120-column Prettier limit. The line is unchanged in this diff and already fails Prettier on acceptance.
- Checking the file's content against its claimed type belongs to saving a document in D2.
