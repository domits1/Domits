# Documents API: POST archive, unarchive and delete

Back to the [Documents API](./documents.md).

Status: **In Development.** The routes are `Controller.archiveDocument`, `Controller.unarchiveDocument` and `Controller.deleteDocument`. Each calls the service method of the same name, which validates the query, builds the transition and hands it to `DocumentRepository.changeDocumentState`.

Archive puts one of the caller's documents aside, unarchive brings it back, and delete removes it from every answer of the API. Delete is soft: the row, its versions, its links, its activity and the stored file are kept.

## Request

`POST {baseUrl}?action=archive&id={document id}`

`POST {baseUrl}?action=unarchive&id={document id}`

`POST {baseUrl}?action=delete&id={document id}`

Headers: `Authorization: <Cognito access token>`, without a `Bearer` prefix. No body; a body that is sent is not read.

| Parameter | Required | Meaning |
| --------- | -------- | ------- |
| `action` | Yes | `archive`, `unarchive` or `delete` |
| `id` | Yes | The `id` of the document, as the [list](./documents_list_format.md) returns it: a lower-case UUID |

Any other parameter is refused, including `hostId` and `status`. The host is always the caller.

## Checks

The checks run in this order. The first that fails answers.

| # | Check | Answer |
| - | ----- | ------ |
| 1 | The [authorization](./documents.md#security--authorization) | `401` or `403` |
| 2 | Only the parameters above are given | 400 `Unknown query parameters: <parameters>.` |
| 3 | `id` is a lower-case UUID | 400 `id must be the id of a document, in lower case.` |
| 4 | The document is the caller's and is not deleted | 404 `The document was not found.` |
| 5 | No other request changed the document at the same time, after three attempts | 409 `This document could not be saved because something changed at the same time. Try again.` |

Rows 2 and 3 are `validateDocumentChangeQuery` in `business/validation/documentQueryValidator.js`, with the messages of view-url. It also refuses an `action` other than the route's own (`action must be archive.` and so on), which the router never lets through.

Row 4 gives the same answer for a document that does not exist, one of another host, and one that is already deleted, so the answer does not reveal whether an id exists. A missing `id` is a `400` from row 3, not a `405`: the router picks the route from the method and the action only.

## State changes

| Route | The document is | Written | Activity |
| ----- | --------------- | ------- | -------- |
| archive | not archived | `status` `archived`, `archived_at` and `updated_at` the time of the request | `DOCUMENT_ARCHIVED` |
| archive | archived | nothing | none |
| unarchive | archived | `status` `active`, `archived_at` `null`, `updated_at` the time of the request | `DOCUMENT_UNARCHIVED` |
| unarchive | not archived | nothing | none |
| delete | archived or not | `status` `deleted`, `deleted_at` and `updated_at` the time of the request. `archived_at` is kept | `DOCUMENT_DELETED` |

- Whether a document is archived is read from `archived_at`, not from `status`.
- A repeat is not an error: archiving an archived document, or unarchiving one that is not archived, answers `200` with the document as it is and writes nothing, not even an activity row.
- A deleted document cannot be changed again: every route answers `404` for it. There is no route to undo a delete.
- The activity row has `actor_id` and `host_id` the caller, `details` `null` and `created_at` the time of the request. The time is read once per request, so the document and its activity carry the same value.
- The read, the update and the activity insert run in one transaction. The document row is read with `pessimistic_write`, so two changes of one document at the same time are a conflict, which is retried.

## Response

`200`:

```json
{
  "document": {
    "id": "String (uuid)",
    "title": "String",
    "description": "String | null",
    "category": "String",
    "status": "active | archived | deleted",
    "visibility": "String",
    "review_status": "String | null",
    "issue_date": "Number | null",
    "expiration_date": "Number | null",
    "created_by": "String",
    "created_at": "Number",
    "updated_at": "Number",
    "archived_at": "Number | null",
    "current_version": {
      "id": "String (uuid)",
      "version_number": "Number",
      "file_name": "String",
      "mime_type": "String",
      "file_size": "Number",
      "uploaded_by": "String",
      "created_at": "Number"
    },
    "links": [{ "entity_type": "property | owner", "entity_id": "String" }]
  }
}
```

- The document has the shape of one item of [GET list](./documents_list_format.md#response), after the change. `current_version` and `links` follow the list rules.
- `deleted_at` is not returned. A deleted document answers with `status` `deleted`.
- The current version and the links are read in the same transaction, after the change: two reads more than the change itself.

## Errors

| Status | When |
| ------ | ---- |
| 400 | Rows 2 and 3 |
| 401 | No token, or Cognito refuses it |
| 403 | The caller is not a `Host` or `Admin` |
| 404 | Row 4 |
| 405 | The action under another method, such as `GET archive`, `PATCH archive` or `DELETE delete`. See [Routing and 405](./documents.md#routing-and-405) |
| 409 | Row 5 |
| 500 | The database cannot be reached, or any other unexpected error. Details are logged, never returned |
