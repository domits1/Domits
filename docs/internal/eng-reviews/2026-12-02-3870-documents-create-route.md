# feat(documents): save a document after its upload

Pull request: #4110
Issue: #3870, split PR D2a-2 (the route of "save a document"; its checks arrived in #4100, the upload types in #4087)
Reviewed: working tree on `3870-documents-create-route`, against acceptance `e77691d1f`, untracked files included
Result: 0 blocking; 1 P3 fixed after review

## What changed

```
POST ?action=create ──▶ index.js (route or 405) ──▶ Controller.createDocument
                                                        │ authorize (401 / 403) before the body is read
                                                        │ parseBody: base64 when flagged ──▶ JSON (400 valid JSON)
                                                        ▼
                                   DocumentService.createDocument(hostId, body)
                                                        │ validateCreateDocument (400s)
                                                        │ confirmUploadedFile ──▶ S3 HeadObject (400s), outside the transaction
                                                        │ one clock value, document id = randomUUID, version id = uuid in the key
                                                        ▼
                                   DocumentRepository.saveDocument
                                                        │ withDsqlRetry ──▶ dataSource.transaction
                                                        │   lock Property (hostid) and Property_Owner (host_id), pessimistic_write
                                                        │   assertLinksFound (400 "A linked property or owner was not found.")
                                                        │   insert document, version, links, DOCUMENT_CREATED activity
                                                        │ 23505 ──▶ 409 already saved; conflict after retries ──▶ 409 changed at the same time
                                                        ▼
                                   201 { document, version, links }, defaults and ids from RETURNING
```

- New: `data/documentRepository.js`, `business/service/documentService.js`, `util/exception/conflictException.js`.
- Changed: `controller/controller.js` (`parseBody`, `createDocument`), `index.js` (`POST create`), `util/constant/responseHeader.json` (`GET,POST,OPTIONS`), `util/constant/documentConstants.js` (`PROPERTY_ENTITY_TYPE`, and `DOCUMENT_ENTITY_TYPES` built from the two type constants).
- [documents_create_format.md](../apis/documents/documents_create_format.md) is now Working; row 23 has the generic concurrent-change message. [documents.md](../apis/documents/documents.md) has the endpoint, the routing table, the CORS header, the database-access setup row, the design notes and the class diagram.

Decisions taken before the code (2026-12-02): both body messages stay as in the contract (`parseBody` for a missing or invalid body, the validator for valid JSON that is not an object); `status`, `visibility` and generated ids come from the database; the concurrent-change message is `This document could not be saved because something changed at the same time. Try again.`; the database access requirement is documented, no AWS setting changed; HeadObject stays outside the transaction.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P3 (5/10) | backend/functions/documents/controller/controller.js:60 | `const body = parseBody(event.body);` ignored `event.isBase64Encoded`. If the API holding the documents resource has binary media types, API Gateway sends the JSON base64-encoded and every create would answer `400 Request body must be valid JSON.` The API setting is not visible in the repository, hence 5/10; `PropertyHandler` and `ReviewSystem` decode base64 bodies, so some APIs here send them | Fixed, as chosen: `parseBody(event)` decodes the body from base64 when `isBase64Encoded` is `true` (`readBodyText`, `:14`), as `ReviewSystem` does. Two controller tests: a base64 body is saved, a flagged body that does not decode to JSON answers `400`. Row 2 of the format page says so |
| P4 (6/10) | backend/functions/documents/data/documentRepository.js:42-49 | The DSQL behaviour the route relies on is only tested against a fake transaction: `RETURNING` of `status`, `visibility` and generated ids, `SELECT … FOR UPDATE` with `In(...)`, `23505` for the version primary key, and `40001` at commit for two concurrent saves. `property-owners` uses the same constructs (`save` with a generated id, `pessimistic_write` with `In`) in production | Accepted. After the deploy to acceptance, save one document twice and check the `201` body has `status` `active`, `visibility` `internal` and link ids, and that the second save answers `409` |
| P4 (5/10) | backend/functions/documents/controller/controller.js:17 | `parseBody` is now the third copy of the `property-owners` version in a controller | Accepted. A shared helper belongs in `backend/functions/.shared/`, and a change there redeploys every Lambda |
| P4 (5/10) | backend/functions/documents/business/service/documentService.js:43 | `confirmUploadedFile` runs before the transaction, so a file deleted between the check and the insert would leave a version without a file | Accepted, as decided: nothing in the API deletes files yet. Revisit with a delete route |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Double click on save | Two saves of one key at the same time | `documentRepository.test.js` "retry finds the key saved" | `40001` retried, then `23505` ▶ `ConflictException` | `409` `This file is already saved as a document.` |
| Save again later | The client repeats a successful save | `documentRepository.test.js` `23505` on the error and on the driver error | `ConflictException` | `409`, no second document |
| Link to another host's owner | A forged or stale owner id | `documentRepository.test.js` host filters, `documentService.test.js` link check | `BadRequestException`, nothing inserted | `400` `A linked property or owner was not found.`, the same as for a missing id |
| Linked property changed meanwhile | The property is updated while the save runs | `documentRepository.test.js` conflict retry and exhausted retries | Retried three times, then `ConflictException` | `409` `This document could not be saved because something changed at the same time. Try again.` |
| Database unreachable or role without access | SSM or DSQL refuses the Lambda | `documentRepository.test.js` other errors are passed on, `controller.test.js` logged `500` | Logged, generic answer | `500` `Something went wrong, please contact support.`; the setup table in documents.md names the permissions |
| Upload missing | The `PUT` never finished | `documentService.test.js` missing file | `BadRequestException` before the transaction | `400` `The file was not found. Upload it again.` |

## Checks

- Mutations, each restored byte-identically and checked with SHA-256, each caught:
  - a) dropping the host filter on the property lookup (1 test fails)
  - b) dropping the host filter on the owner lookup (1)
  - c) mapping `23505` to a `500` (3)
  - d) calling the repository before `confirmUploadedFile` (5)
  - e) removing `withDsqlRetry` around the transaction (3)
- `npx cross-env TEST=true jest test/documents`: 10 suites, 290 tests pass.
- Full suite with `npx cross-env TEST=true jest`, run again after the P3 fix: 30 suites fail, none in `documents`, and nothing in this diff touches them. They are the 27 known environmental failures plus 3 `general-crud-payment-handler` suites (`stripeAccountController`, `stripeAccountRecoveryAllowlist`, `stripeAccountService`) that cannot load `react-select-country-list` from `ORM/util/countryCode.js`, the same missing local module as before, now reached through code that is new on acceptance. In an earlier, slower run `ReviewSystem/reviewEntities` and `property-tasks/taskService.getUploadUrl.signing` also failed under load (a circular-JSON report and a 10 s timeout); both pass alone and in the final run.
- Prettier: every changed JS and JSON file is clean. The two Markdown pages differ from Prettier only in table padding, which they already did on acceptance.

## What already exists

- The transaction, the retry and the locked reads follow `property-owners/data/repository.js` (`replacePropertyShares`, `archiveOwner`), including `isUniqueViolation` on `error.code` and `error.driverError.code`.
- The link check is handed in by the service, as `property-owners` hands in `assertWritable`, so the rule stays in the business layer and only the repository calls `Database`.
- `validateCreateDocument` and `confirmUploadedFile` from #4100 are used unchanged.

## Live check 2026-12-02

Done on 2 Dec 2026 on acceptance, after #4110 was merged and deployed, from the browser as a logged-in host, with a 16-byte `text/plain` file and no links.

| Check | Expected | Result |
|---|---|---|
| `GET ?action=upload-url` | `200` with a signed URL and a key | `200` |
| `PUT` to the signed URL | `200` | `200` |
| `POST ?action=create` | `201` with the stored rows | `201`, see below |
| `POST ?action=create` again with the same key | `409` | `409` `This file is already saved as a document.` |
| `document_activity` (psql, schema `main`) | One `DOCUMENT_CREATED` row | Exactly one row, `action` `DOCUMENT_CREATED`, `details` `null`, `created_at` equal to the document's and the version's |

The `201` body had:

- `status` `active` and `visibility` `internal`, from the database via `RETURNING`. This settles the open point of the P4 on `documentRepository.js:42-49` for a save without links.
- `current_version_id` equal to `version.id`, and the version id equal to the UUID in the storage key.
- `version_number` `1`; `mime_type` `text/plain` and `file_size` `16`, read from S3.
- `host_id`, `created_by` and `uploaded_by` from the token.
- `title` defaulted to the file name.
- One clock value for `created_at` and `updated_at` on every row.

Not covered yet: a save with links, so the locked property and owner lookup (`SELECT … FOR UPDATE` with `In(...)`) and the `document_relationship` rows have not run on DSQL. Check them with the next save that links a property and an owner.

## Live check of the create route with links (2026-12-02)

Done on acceptance, as the live check above, with links.

| Check | Expected | Result |
|---|---|---|
| `POST ?action=create` linking one property and one owner of the host | `201` with two links | `201`, two `document_relationship` rows, confirmed in psql (schema `main`) |
| The same save with an owner id that does not belong to the host | `400`, nothing written | `400` `A linked property or owner was not found.`, no version written (0 rows) |

This closes the "not covered yet" point of the live check above: the locked property and owner lookup and the `document_relationship` rows have now run on DSQL.

## Not in scope

- Listing and reading documents: D2b.
- The Lambda timeout and memory: a cold create now reads SSM, signs a DSQL token, connects and calls HeadObject. Compare the setting with `property-owners` in the console; not visible in the repository.
- Moving `parseBody` to `backend/functions/.shared/`: a change there redeploys every Lambda.
- Deleting the stored file when the save fails: an uploaded file that is never saved already stays in storage (Todo in documents.md).
