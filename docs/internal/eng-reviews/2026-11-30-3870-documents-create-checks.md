# feat(documents): the checks for saving a document

Pull request: (to be opened)
Issue: #3870, split PR D2a-1 (the checks of "save a document"; the route, the controller and the database write follow in D2a-2)
Depends on: #4087 (the confirmed upload types and the 5 MB limit). This branch contains it; the pull request is opened only after #4087 is merged into acceptance
Reviewed: working tree on `3870-documents-create-checks`, against `3870-documents-upload-types`
Result: 0 blocking; 2 P3 fixed after review

## What changed

```
             (D2a-2, not in this PR)
POST ?action=create ──▶ Controller.authorize ──▶ parseBody
                                                     │
                                                     ▼
                             validateCreateDocument(body, hostId)      400s, rows 3-16 of the format page
                                                     │ key in the caller's folder ──▶ version_id = uuid in the key
                                                     ▼
                             confirmUploadedFile(key, storageRepository)
                                                     │ StorageRepository.findUploadedFile ──▶ S3 HeadObject
                                                     │   NotFound / 404 ──▶ null ──▶ 400 "The file was not found."
                                                     │   anything else ──▶ rethrown ──▶ 500
                                                     │ validateUpload(ContentType, ContentLength) + extension of the key
                                                     ▼
                                        { mimeType, fileSize } from S3
                                                     │
                                                     ▼
             (D2a-2) documentRepository: link checks + four inserts in one transaction
```

- `util/constant/documentConstants.js`: the ten categories, the entity types `property` and `owner`, the action `DOCUMENT_CREATED`, and the limits (title and file name 255, description 2000, links 20, entity id 255).
- `validateCreateDocument(body, hostId)` returns the normalised fields and `version_id`, the uuid taken from the key.
- `StorageRepository.findUploadedFile(key)` and `confirmUploadedFile(key, storageRepository)`. The second reuses `validateUpload`, so stored files pass the same type and size rules, with the same messages, as the upload link.
- `uploadValidator.js` exports `isAllowedExtension`; nothing else changes there.
- [documents_create_format.md](../apis/documents/documents_create_format.md) holds the full contract of `POST ?action=create`, marked Planned. [documents.md](../apis/documents/documents.md) has the categories table, the Planned row, and design notes for the key-derived version id and the HeadObject check with its `s3:ListBucket` dependency.

Confirmed by product on 2026-11-30: `file_name` and `category` are required; `title` (defaults to `file_name`), `description`, `issue_date` and `expiration_date` are optional. Links to archived owners and inactive properties are allowed when they belong to the host. The ten category keys map to the product labels in documents.md.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (8/10) | backend/functions/documents/business/validation/documentValidator.js:145 | `return { entity_type: entityType, entity_id: entityId };` kept an owner id as sent, while `UUID_PATTERN` had the `/i` flag. `ABC…` and `abc…` for one owner passed the duplicate check (`:156`, `${link.entity_type}/${link.entity_id}`), both match the owner in a uuid lookup, and the unique index on the varchar `entity_id` would not stop two relationship rows | Fixed, as chosen: upper case is refused. `/i` removed; the message is `An owner link needs the id of the owner, in lower case.` The owner-id test refuses `OWNER_ID.toUpperCase()` |
| P3 (7/10) | backend/functions/documents/business/validation/documentValidator.js:99 and :111 | `title` and `description` accepted control characters, including U+0000. Postgres `text` and `varchar` cannot store NUL, so the create route would answer `500` for a body that should be a `400`. Not verified against DSQL; the Postgres behaviour is known | Fixed, as chosen, the way owners does it: `title` refuses every control character, as `file_name` does; `description` allows only tab, line feed and carriage return (`MULTILINE_TEXT_CONTROL_CHARACTERS`, like the owners' `notes`). Tests for NUL, BEL, DEL, tab and line breaks |
| P4 (6/10) | backend/functions/documents/business/service/uploadConfirmation.js:14 | `validateUpload(storedFile.contentType, String(storedFile.contentLength))` answers `fileSize must be the size of the file in bytes.` when S3 returns no `ContentLength`, a message about a field the client did not send | Accepted. HeadObject always returns `ContentLength` for an existing object; the case is tested so the behaviour cannot change unnoticed |
| P4 (5/10) | backend/functions/documents/util/constant/documentConstants.js:16 | `OWNER_ENTITY_TYPE = "owner"` restates a value of `DOCUMENT_ENTITY_TYPES` | Accepted. It names the one type with an id rule |
| P4 (5/10) | backend/functions/documents/util/constant/documentConstants.js:18 | `DOCUMENT_CREATED_ACTION` is not used yet | Accepted. Asked for in this PR; D2a-2 writes the activity row with it |
| P4 (5/10) | docs/internal/apis/documents/documents_create_format.md, row 23 | The `409` message for a concurrent change to a linked property or owner, `A linked property or owner changed at the same time. Try again.`, was chosen here; product has not seen it | Accepted as the planned text; confirm or change it with the route in D2a-2 |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Key of another host | A client reuses a key from another account | `documentValidator.test.js` key cases | `BadRequestException` | `400`, request a new link |
| Upload never finished | The `PUT` failed or expired, then the client saves | `uploadConfirmation.test.js` not-found case, `storageRepository.uploadedFile.test.js` `NotFound` and `404` | `null` ▶ `BadRequestException` | `400` `The file was not found. Upload it again.` |
| Role without `s3:ListBucket` | A future dedicated role grants only `s3:GetObject` | `storageRepository.uploadedFile.test.js` `403` is rethrown | Logged `500` | `500`, and the log shows the `403`. Documented in documents.md, so the role keeps `s3:ListBucket` |
| Stored file differs from the key | An object put under the key by another path | `uploadConfirmation.test.js` type, size and extension cases | `BadRequestException` | `400` with the type, size or mismatch message |
| `DOCUMENTS_BUCKET` missing | The environment variable is removed | `storageRepository.uploadedFile.test.js` | Error before S3 is called | `500`, the log says `DOCUMENTS_BUCKET is not set` |

## Checks

- Mutations, each restored byte-identically and checked with SHA-256: accepting another host's key (3 tests fail), trusting a size above the limit from S3 (3 fail), accepting a category outside the list (5 fail), and mapping a `403` from HeadObject to "not found" (3 fail). The two validator mutations were run again on the final file, after the review fixes.
- `test/documents`: 8 suites, 235 tests pass.
- Full suite with `npx cross-env TEST=true jest`: the same 27 known environmental suites fail and nothing else. 20 cannot load a module that is missing locally (`@aws-sdk/client-cloudwatch`, `react-select-country-list`, `fast-xml-parser`), 4 compare against files checked out with CRLF, 3 need AWS credentials. None is in `documents`.
- Prettier: the new and changed files are clean, apart from the CRLF of the checkout.

## What already exists

- The upload rules: `confirmUploadedFile` calls `validateUpload` instead of restating the type list, the limit or the messages.
- The owners' body validation: the whitelist message `Unknown or read-only fields: …`, `Request body must be a JSON object.` and the control-character rule for multi-line text follow `property-owners/business/validation/ownerValidator.js`. The two helpers are copied, not shared, because a change in `backend/functions/.shared/` redeploys every Lambda.
- The S3 client: `findUploadedFile` uses the client `StorageRepository` already creates, with `requestChecksumCalculation: "WHEN_REQUIRED"`.

## Not in scope

- The route, the CORS change, `parseBody`, the controller, `documentRepository` and the service that ties them together: D2a-2.
- Listing documents: D2b.
- A unique index on `document_version.storage_key`. Not needed: the version id is the uuid in the key, so a second save collides with the primary key (design note in documents.md).
- Escaping `file_name` for a `Content-Disposition` header. `"` and `;` are allowed in a file name; the download route has to quote it.
- The web client, with the translated category labels in `content/*.json`.
