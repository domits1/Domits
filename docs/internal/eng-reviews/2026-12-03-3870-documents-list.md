# feat(documents): list the caller's documents

Pull request: not opened yet
Issue: #3870, split PR D2b (list documents; the create route arrived in #4110, its live checks are in [2026-12-02-3870-documents-create-route.md](./2026-12-02-3870-documents-create-route.md#live-check-of-the-create-route-with-links-2026-12-02))
Reviewed: working tree on `3870-documents-list`, against acceptance `9bcdf754f`, untracked files included
Result: 0 blocking; 3 P4 accepted

## What changed

```
GET ?action=list ──▶ index.js (route or 405) ──▶ Controller.listDocuments
                                                    │ authorize (401 / 403), host = token Username
                                                    ▼
                               DocumentService.listDocuments(hostId, query)
                                                    │ validateListDocumentsQuery (400s)
                                                    │   unknown parameters refused
                                                    │   readCategory, readLink shared with create
                                                    ▼
                               DocumentRepository.findDocuments({ hostId, category, entity })
                                                    │ 0 entity filter: document_relationship (host_id, type, id)
                                                    │     nothing ──▶ [] without further queries
                                                    │ 1 document (host_id, archived_at NULL, deleted_at NULL,
                                                    │     category?, id IN?) ORDER created_at DESC, id DESC
                                                    │     nothing ──▶ []
                                                    │ 2 document_version (host_id, id IN current ids) ┐ Promise.all
                                                    │ 3 document_relationship (host_id, document_id IN) ┘
                                                    ▼
                               toListedDocuments ──▶ 200 { documents: [...] }
                                 no host_id, no storage_key, current_version or null,
                                 links as { entity_type, entity_id }
```

- New: `business/validation/documentQueryValidator.js`, `util/mapping/listedDocument.js`, [documents_list_format.md](../apis/documents/documents_list_format.md).
- Changed: `documentValidator.js` exports `readCategory` and `readLink` (no behaviour change), `documentService.js` (`listDocuments`), `documentRepository.js` (`findDocuments`), `controller.js` (`listDocuments`), `index.js` (`GET list`). [documents.md](../apis/documents/documents.md) has the endpoint, the routing table, the design notes, the class diagram, the file list, the Todo and the Planned row.

Decisions taken before the code (2026-12-03): no status filter, only `archived_at IS NULL AND deleted_at IS NULL`, and no status value in code; `{ "documents": [...] }` with the shape above; Host and Admin, own documents only, the same `authorize` as create; order `created_at DESC, id DESC`; no pagination, documented as safe for a few hundred documents per host, with room for `limit` and `offset` later.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | backend/functions/documents/business/validation/documentValidator.js:43 | A wrong `entity_type` or `entity_id` on the list answers `Each link needs an entity_type of property or owner and an entity_id of 1 to 255 characters.` The words "each link" come from the create body and read slightly off for a query parameter | Accepted: the shared message keeps one rule and one wording for create and list, as decided. Both names in it are the parameter names |
| P4 (5/10) | backend/functions/documents/business/validation/documentQueryValidator.js:11 | `isAbsent` is the second copy of `documentValidator.js:48` | Accepted: exporting a two-line helper for one caller adds surface without removing a rule |
| P4 (5/10) | backend/functions/documents/data/documentRepository.js:90-104 | The four reads run outside a transaction, so a document archived or saved while the list runs can come back without its links or version in that one answer | Accepted: every query is host-scoped, so the worst case is one stale answer of the caller's own data. Documented in documents.md |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Another host's documents | A forged `hostId` in the query | `documentQueryValidator.test.js` unknown parameters, `controller.test.js` host from the token | `400` before any read | `Unknown query parameters: hostId.` |
| Another host's rows | A version or link row of another host with a matching id | `documentRepository.test.js` host on every query (mutations a, b, c, g) | `host_id` in each `where` | Never returned |
| Filter on an entity without documents | A property of another host, or of the caller without documents | `documentRepository.test.js` empty entity filter (mutation f) | `[]` without the document query | `200` `{ "documents": [] }` |
| Many documents | A host with hundreds of documents | `documentRepository.test.js` one query each, however many documents (mutation e) | Four queries at most | One full answer; pagination is a Todo |
| Database unreachable | SSM or DSQL refuses the Lambda | `documentRepository.test.js` error passed on, `controller.test.js` logged `500` | Logged, generic answer | `500` `Something went wrong, please contact support.` |
| Version missing | `current_version_id` set, the version row not found for the host | `documentService.test.js` null current version | Mapped to `null` | The document with `current_version: null` |

## Checks

- Mutations of `documentRepository.js`, each restored byte for byte and checked with SHA-256, each caught:
  - a) dropping `host_id` on the document query (3 tests fail)
  - b) dropping `host_id` on the version query (1)
  - c) dropping `host_id` on the links query (1)
  - d) dropping the `archived_at` / `deleted_at` filter (3)
  - e) reading the versions once per document (4), and the links once per document (4)
  - f) skipping the early `[]` when the entity filter finds no documents (1)
  - g) extra: dropping `host_id` on the entity filter query (1)
- `npx cross-env TEST=true jest test/documents`: 11 suites, 358 tests pass. The 290 tests from before pass unchanged after the export refactor.
- Full suite with `npx cross-env TEST=true jest`: 31 suites fail, none in `documents` and none in a file this diff touches. 24 cannot load a module that is missing locally (`@aws-sdk/client-cloudwatch`, `react-select-country-list`, `fast-xml-parser`), 4 compare against files checked out with CRLF, 3 need AWS credentials. That is one more missing-module suite than the previous record: `UnifiedMessaging/controller/inboxChannelPreferenceController.test.js`, which cannot load `@aws-sdk/client-cloudwatch`.
- Prettier: every changed JS file is clean.

## What already exists

- The query validator follows `property-owners/business/validation/financialDataValidator.js`: unknown parameters refused with `Unknown query parameters: …`, and `action` checked.
- The category and link rules are the create rules: `readCategory` and `readLink` are exported from `documentValidator.js`, not copied.
- The indexes from the runbooks cover every query: `document_host_id_idx` and `document_host_id_category_idx`, the version primary key, `document_relationship_host_id_entity_idx`, and `document_relationship_document_entity_unique` for `document_id`.
- Bigint columns come back as numbers through the transformers in `ORM/models/modelSchemaUtils.js`, so the list answers numbers as create does.

## Live check

Not done yet. After the deploy to acceptance, list as a logged-in host without filters, with `category`, and with `entity_type` and `entity_id` of the property and owner from the [create live check](./2026-12-02-3870-documents-create-route.md#live-check-of-the-create-route-with-links-2026-12-02), and check that `hostId` in the query answers `400`.

## Live check 2026-12-07

Done on 7 Dec 2026 on acceptance, from the browser as a logged-in host with 2 saved documents.

| Check | Expected | Result |
|---|---|---|
| `GET ?action=list` | `200` with the host's documents, newest first | `200`, the host's 2 documents, newest first |
| `current_version` of each document | The saved version | Present on both, `version_number` `1` |
| `links` of each document | The links that were saved | 2 and 0 links, matching what was saved |
| `GET ?action=list&hostId=…` | `400` | `400` `Unknown query parameters: hostId.` |

The `category` and `entity_type`/`entity_id` filters were not part of this check.

## Not in scope

- Pagination: decided against for now; documented with room for `limit` and `offset`.
- Reading one document, versions, view links, archiving: later D-PRs.
- A web client for the list.
