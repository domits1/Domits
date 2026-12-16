# feat(documents): archive, unarchive and soft delete, archived list, archived documents open

Pull request: not opened yet
Issue: #3870, after the view-url route ([2026-12-08-3870-documents-view-url.md](./2026-12-08-3870-documents-view-url.md)) and the web upload form ([2026-12-11-3870-documents-web-upload-form.md](./2026-12-11-3870-documents-web-upload-form.md))
Reviewed: working tree on `3870-documents-archive-delete`, against acceptance `d586b43fc` (merge base with `origin/acceptance`), untracked files included
Result: 0 blocking; 6 P4 reported, 1 fixed, 5 accepted

## What changed

```
A) POST ?action=archive|unarchive|delete&id=<uuid>      (no body)
   index.js ROUTES.POST[action] ──▶ Controller.<action>Document ── changeState ── authorize (Host, Admin)
        ▼
   DocumentService.<action>Document(hostId, query)
        ├─ validateDocumentChangeQuery(action, query) ── unknown params, action, id (UUID_PATTERN) ──▶ 400
        ├─ now = clock()                                            once per request, before the retries
        ├─ DocumentRepository.changeDocumentState({ hostId, documentId, transition })
        │     withDsqlRetry(transaction(manager =>
        │       1. Document.findOne { id, host_id, deleted_at IS NULL }, pessimistic_write ── none ──▶ null
        │       2. change = transition(row)
        │            archive    archived_at null      ▶ { status archived, archived_at now, updated_at now }
        │            unarchive  archived_at not null  ▶ { status active, archived_at null, updated_at now }
        │            delete     always                ▶ { status deleted, deleted_at now, updated_at now }
        │            otherwise                        ▶ null: nothing written
        │       3. change ▶ Document.update({ id, host_id }, changes)
        │                   Document_Activity.insert(DOCUMENT_ARCHIVED | _UNARCHIVED | _DELETED)
        │       4. current version and links of the caller's host
        │     ))  DSQL conflict after 3 attempts ──▶ 409 concurrent change
        ├─ null ──▶ 404 "The document was not found."
        └─ toListedDocuments ──▶ 200 { document }

B) GET ?action=list[&archived=true]
   validateListDocumentsQuery ── archived absent ▶ false, "true" ▶ true, anything else ▶ 400
   findListedDocuments where archived_at: archived ? Not(IsNull()) : IsNull(), deleted_at: IsNull()
   listedDocument.js returns archived_at

C) GET ?action=view-url
   findUndeletedDocument (was findOpenDocument) { id, host_id, deleted_at IS NULL }   archived documents open
```

- **Decisions, 2026-12-15:**
  - a) POST actions on the one resource, not `PATCH` or `DELETE`: the CORS header and the API Gateway method already allow `POST`.
  - b) A repeat answers `200` with the document as it is and writes nothing, no activity row either.
  - c) `status` is written alongside the timestamps; every rule reads the timestamps.
  - d) Archived documents open and download, pending Stefan's confirmation.
  - e) Delete keeps the S3 object, the versions, the links and the activity.
  - f) No undo of a delete in the first version.
- **Constants:** `ACTIVE_DOCUMENT_STATUS`, `ARCHIVED_DOCUMENT_STATUS`, `DELETED_DOCUMENT_STATUS`, `DOCUMENT_ARCHIVED_ACTION`, `DOCUMENT_UNARCHIVED_ACTION`, `DOCUMENT_DELETED_ACTION` in `documentConstants.js`, next to `DOCUMENT_CREATED_ACTION`. `test/ORM/documentEntity.test.js` now checks `ACTIVE_DOCUMENT_STATUS` against the column default in `20261124_document.sql`, `schema.psql`, the migration's `up()` and the entity.
- **No migration.** `status`, `archived_at`, `deleted_at` and `updated_at` exist since `20261124_document`; there is no CHECK on `status` and none on `action`, by design of the runbooks.
- **Response shape:** one list item, after the change. It needs two reads more than the change itself (current version and links), done in the same transaction with the list's own helpers `findCurrentVersions` and `findDocumentLinks`.
- **Missing id:** `POST archive` without `id` answers `400` from the validator, not `405`. The router keeps picking a route from method and action only, as for view-url.

## Findings

| Severity | Where | Finding | Decision |
|---|---|---|---|
| P4 (6/10) | backend/functions/documents/data/documentRepository.js:89 | `findOpenDocument` is renamed `findUndeletedDocument` in the same change that drops its `archived_at` condition. CLAUDE.md asks for refactoring in its own commit | Accepted (decision 2026-12-15): the rename stays in the view-url commit, because the new name describes the new condition |
| P4 (5/10) | backend/functions/documents/business/service/documentService.js:114 | `DocumentService.changeDocumentState(hostId, query, stateChange)` and `DocumentRepository.changeDocumentState(request)` share a name with different arguments | Fixed (decision 2026-12-15): the service method is now `applyStateChange`; the repository keeps `changeDocumentState` |
| P4 (5/10) | backend/functions/documents/controller/controller.js:88 | `changeState` dispatches on a method name string, `this.documentService[serviceMethod]` | Accepted: the three names are literals in the same file, and the controller tests call each route |
| P4 (5/10) | backend/functions/documents/data/documentRepository.js:18 | The 409 reads "This document could not be saved…" for archive, unarchive and delete too | Accepted (decision 2026-12-15): one concurrent-change message for every write of the Lambda |
| P4 (4/10) | backend/functions/documents/controller/controller.js:85 | A body sent with archive, unarchive or delete is not read and not refused | Accepted (decision 2026-12-15): the format file says so; refusing it would need a body parse for no gain |
| P4 (4/10) | backend/functions/documents/data/documentRepository.js:114 | Each state change runs two reads after the write, for the list-shaped answer | Accepted (decision 2026-12-15), the list-shaped answer is kept: one row each by primary key or indexed `document_id`; the smaller answer `{ document: { id, status, archived_at, updated_at } }` remains possible if the web does not need the card |

## Failure modes

| Path | Realistic failure | Test | Handling | What the user sees |
|---|---|---|---|---|
| Change query | Missing, upper-case or malformed id, unknown parameter | documentQueryValidator.test.js `validateDocumentChangeQuery` | 400 before the clock or the database | The message of the check |
| Another host's, a missing or a deleted document | Guessed, stale or second-tab id | documentRepository.test.js lock scope; documentService.test.js 404 | Lock read scoped to `host_id` and `deleted_at IS NULL`; one 404 | `The document was not found.` |
| Double click on archive | The second request finds it archived | documentService.test.js "writes nothing to archive a document that is already archived"; documentRepository.test.js no-op | Transition returns null; no update, no activity | `200` with the archived document |
| Two tabs change one document at once | DSQL write conflict | documentRepository.test.js retry, then 409 | Retried twice; then 409 | `…something changed at the same time. Try again.` |
| The update or the activity insert fails | Database error inside the transaction | documentRepository.test.js "passes any other database error on without retrying" (update) and "passes an error of the activity insert on without retrying or committing" | Transaction rolls back, logged 500 | The generic message; the document is unchanged |
| `archived=false` | Client sends the default explicitly | documentQueryValidator.test.js, documentService.test.js | 400 | `archived must be true.` |
| Archived document opened | Host opens a document from the archived view | documentRepository.test.js where clause; documentService.test.js signs an archived document | No `archived_at` condition | The file opens |
| Status default drifts | Someone changes the DB default or the constant | documentEntity.test.js active status | Test fails | Nothing; caught before merge |

## Checks

- Tests first: the new tests ran red before the code (6 suites, 142 tests failing), then green.
- Mutations, each restored byte for byte and checked with SHA-256, each caught by `jest test/documents`:
  - a) `host_id` dropped from the lock scope (1 test fails)
  - b) `deleted_at IS NULL` dropped from the lock scope, so a deleted document can be deleted again (1)
  - c) the activity insert dropped, so archive writes no activity row (1)
  - d) archive always changes, so a repeat writes a second activity row (1)
  - e) `archived=true` ignored by the list query (1)
  - f) view-url refuses archived documents again (1)
  - g) an error of the activity insert swallowed (1)
- `npx cross-env TEST=true jest test/documents test/ORM/documentEntity.test.js`: 13 suites, 664 tests pass (528 before, 136 new).
- Full backend suite (`npm test`), run on the earlier base `d82db206d` before the branch moved to `d586b43fc`, and not run again since: 33 suites and 26 tests fail, 9659 tests pass. The same suites fail with the 13 changed files swapped back to `HEAD` (33 suites, 26 tests, 9524 pass), and none of them imports `functions/documents` or the document models.
- Prettier 3.8.1 with the repository `.prettierrc`: every changed JS file is clean except for its CRLF working-copy line endings, which the base files have too. The backend has no ESLint configuration.

## What already exists

- `withDsqlRetry`, `isDsqlConflict`, `PESSIMISTIC_WRITE`, `insertRows`, `findCurrentVersions`, `findDocumentLinks`, `toListedDocuments`, `assertQueryOf`, `readDocumentId` and the concurrent-change message are reused, not copied.
- From `property-owners` `archiveWhenFree`: one transaction in `withDsqlRetry`, the row locked by id and host, a rule handed in by the service, the update scoped by id and host. Not taken over: its `PATCH` route, and its silent no-op without an answer body.
- From create: one clock value per request, the activity row with `actor_id` the caller and `details` `null`.

## Live check (plan)

API Gateway needs no new method: the resource already has `POST`, and the CORS header already allows it. After the deploy to acceptance, from the browser as a logged-in host, with two saved documents:

| Check | Expected |
|---|---|
| `POST ?action=archive&id=<document id>` | `200 { document }` with `status` `archived` and `archived_at` set |
| The same again | `200`, the same `archived_at`, no second activity row |
| `GET ?action=list` | The document is gone |
| `GET ?action=list&archived=true` | Only the archived document |
| `GET ?action=view-url&id=<archived id>` and open the link | The file opens |
| `POST ?action=unarchive&id=<document id>` | `200`, `status` `active`, `archived_at` `null`; back in the default list |
| `POST ?action=delete&id=<other id>` | `200`, `status` `deleted`; in neither list |
| `POST ?action=archive&id=<deleted id>` and `GET ?action=view-url&id=<deleted id>` | `404` `The document was not found.` |
| `GET ?action=archive&id=<document id>` | `405` |
| `document_activity` rows for both documents | `DOCUMENT_CREATED`, `DOCUMENT_ARCHIVED`, `DOCUMENT_UNARCHIVED`; `DOCUMENT_CREATED`, `DOCUMENT_DELETED` |

## Not in scope

- The web buttons, the confirm dialog and the archived view: the web PR.
- Undo of a delete: decision f.
- Removing the file or the versions of a deleted document: no retention rule is decided.
- A route that reads the activity log.
- An Admin acting on another host's document: `actor_id` and `host_id` are both the caller, as for every route of this Lambda.
