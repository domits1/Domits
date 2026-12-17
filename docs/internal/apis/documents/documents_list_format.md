# Documents API: GET list

Back to the [Documents API](./documents.md).

Status: **In Development.** The route is `Controller.listDocuments`, which calls `DocumentService.listDocuments`; the database reads are `DocumentRepository.findDocuments`.

Lists the documents of the caller's host that are neither archived nor deleted, newest first, each with its current version and its links. With `archived=true` it lists the archived documents instead. Filters narrow the list to one category, to the documents linked to one property or owner, or both. Deleted documents are never listed.

## Request

`GET {baseUrl}?action=list`

`GET {baseUrl}?action=list&category={category}&entity_type={property|owner}&entity_id={id}`

`GET {baseUrl}?action=list&archived=true`

Headers: `Authorization: <Cognito access token>`, without a `Bearer` prefix.

| Parameter | Required | Meaning |
| --------- | -------- | ------- |
| `action` | Yes | `list` |
| `category` | No | One of the [categories](./documents.md#categories). Only documents of that category are listed |
| `entity_type` | With `entity_id` | `property` or `owner` |
| `entity_id` | With `entity_type` | The id of the property, or the lower-case UUID of the owner. Only documents linked to it are listed |
| `archived` | No | `true` to list only the archived documents that are not deleted. Absent: only the documents that are neither archived nor deleted. It combines with the other filters |

The category and link rules are the ones of [POST create](./documents_create_format.md): the same checks in `documentValidator.js` (`readCategory`, `readLink`) answer with the same messages.

Any other parameter is refused, including `hostId`, `host_id`, `status`, `limit` and `offset`. The host is always the caller. This differs from upload-url, which ignores parameters it does not know.

## Checks

The checks run in this order. The first that fails answers.

| # | Check | Answer |
| - | ----- | ------ |
| 1 | The [authorization](./documents.md#security--authorization) | `401` or `403` |
| 2 | Only the parameters above are given | 400 `Unknown query parameters: <parameters>.` |
| 3 | `category`, when given | 400 `category must be one of: ownership_property, agreements_contracts, financial_documents, tax_legal, insurance, maintenance_inspections, compliance_safety, identity_verification, property_information, other_documents.` |
| 4 | `entity_type` and `entity_id` are both given, or neither | 400 `entity_type and entity_id must be given together.` |
| 5 | `entity_type` is known and `entity_id` is 1 to 255 characters | 400 `Each link needs an entity_type of property or owner and an entity_id of 1 to 255 characters.` |
| 6 | An owner's `entity_id` is a lower-case UUID | 400 `An owner link needs the id of the owner, in lower case.` |
| 7 | `archived`, when given, is exactly `true` | 400 `archived must be true.` |

`archived=false` is refused rather than read as the default, so a client cannot believe it asked for something the list does not do. Leave the parameter out for the documents that are not archived.

Rows 2 to 7 are `validateListDocumentsQuery` in `business/validation/documentQueryValidator.js`. It also refuses an `action` other than `list` (`action must be list.`), which the router never lets through.

A property or owner that does not exist, or that belongs to another host, is not an error: the list is empty, the same as for an entity of the caller's host without documents.

## Response

`200`:

```json
{
  "documents": [
    {
      "id": "String (uuid)",
      "title": "String",
      "description": "String | null",
      "category": "String",
      "status": "String",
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
  ]
}
```

- `documents` is `[]` when nothing matches.
- Order: `created_at` descending, then `id` descending, so documents saved in the same millisecond keep a stable order.
- `current_version` is `null` when the document has no current version, or when that version is not found for the caller's host.
- `links` is `[]` for a document without links, and holds every link of the document, not only the one filtered on. Its order is `created_at`, then `id`, ascending.
- `host_id` is never returned, because it is always the caller. `storage_key` is never returned: [GET view-url](./documents_view_url_format.md) gives a link to the file instead. `deleted_at` is never returned, because a listed document is never deleted.
- `archived_at` is `null` in the default list, and the time of archiving with `archived=true`.
- `status` and `visibility` are returned as stored. The list does not filter on `status`; what it leaves out is decided by `archived_at` and `deleted_at`. `status` is written by [archive, unarchive and delete](./documents_archive_delete_format.md).

### No pagination

The list is not paginated: one request returns every matching document of the host. That is safe for a few hundred documents per host. The answer is an object, not a bare array, so `limit` and `offset` parameters and a field such as `total` can be added later without breaking clients. Until then `limit` and `offset` are refused as unknown parameters.

## Errors

| Status | When |
| ------ | ---- |
| 400 | Rows 2 to 7 |
| 401 | No token, or Cognito refuses it |
| 403 | The caller is not a `Host` or `Admin` |
| 500 | The database cannot be reached, or any other unexpected error. Details are logged, never returned |
