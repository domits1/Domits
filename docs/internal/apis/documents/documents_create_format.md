# Documents API: POST create

Back to the [Documents API](./documents.md).

Status: **Working.** The route is `Controller.createDocument`, which calls `DocumentService.createDocument`; the database write is `DocumentRepository.saveDocument`.

Saves a file that was uploaded with an [upload-url](./documents_upload_url_format.md) link as a document of the caller's host, with its first version, its links and one activity row.

The fields are confirmed by product on 2026-11-30: `file_name` and `category` are required; `title` (defaults to `file_name`), `description`, `issue_date` and `expiration_date` are optional, except that `expiration_date` is required for `agreements_contracts` (confirmed on 2026-12-03). Links to archived owners and inactive properties are allowed when they belong to the host.

## Request

`POST {baseUrl}?action=create`

Headers: `Authorization: <Cognito access token>`, without a `Bearer` prefix, and `Content-Type: application/json`.

```json
{
  "key": "documents/<host id>/<uuid>.pdf",
  "file_name": "Lease 2026.pdf",
  "category": "agreements_contracts",
  "title": "Lease 2026",
  "description": "Signed by both parties.",
  "issue_date": 1790000000000,
  "expiration_date": 1821536000000,
  "links": [
    { "entity_type": "property", "entity_id": "<property id>" },
    { "entity_type": "owner", "entity_id": "<owner uuid>" }
  ]
}
```

| Field | Required | Meaning |
| ----- | -------- | ------- |
| `key` | Yes | The `key` that upload-url returned to the caller |
| `file_name` | Yes | The name of the file as the user chose it. Trimmed, 1 to 255 characters, without `/`, `\` or control characters |
| `category` | Yes | One of the [categories](./documents.md#categories) |
| `title` | No | Trimmed, 1 to 255 characters, without control characters. Absent or `null`: the trimmed `file_name` |
| `description` | No | Text of at most 2000 characters. Tabs and line breaks are allowed, other control characters are not. Absent or `null`: `null` |
| `issue_date` | No | A whole, non-negative number of epoch milliseconds. Absent or `null`: `null` |
| `expiration_date` | No, except for `agreements_contracts` | Same as `issue_date`, and not before it when both are given. Required when `category` is `agreements_contracts` |
| `links` | No | At most 20 links, each `{ entity_type, entity_id }` and each only once. `entity_type` is `property` or `owner`; `entity_id` is 1 to 255 characters, and a lower-case UUID for an owner. Absent or `null`: no links |

Any other field, including `host_id`, `id`, `mime_type`, `file_size` and `version_number`, is refused. The host is always the caller. The type and size of the file are read from storage, never from the body.

## Checks

The checks run in this order. The first that fails answers.

| # | Check | Answer |
| - | ----- | ------ |
| 1 | The [authorization](./documents.md#security--authorization) | `401` or `403` |
| 2 | The body is valid JSON. A body that API Gateway flags with `isBase64Encoded` is decoded from base64 first | 400 `Request body must be valid JSON.` |
| 3 | The body is a JSON object | 400 `Request body must be a JSON object.` |
| 4 | The body has only the fields above | 400 `Unknown or read-only fields: <fields>.` |
| 5 | `key` is `documents/<caller's host id>/<lower-case uuid>.<extension>`, the extension being one of the [upload types](./documents_upload_url_format.md#checks) | 400 `key must be the key that upload-url returned to you. Request a new upload link and upload the file again.` |
| 6 | `file_name` | 400 `file_name is required: 1 to 255 characters, without / or \ or control characters.` |
| 7 | `category` | 400 `category must be one of: ownership_property, agreements_contracts, financial_documents, tax_legal, insurance, maintenance_inspections, compliance_safety, identity_verification, property_information, other_documents.` |
| 8 | `title` | 400 `title must be 1 to 255 characters, without control characters.` |
| 9 | `description` | 400 `description must be text of at most 2000 characters, without control characters other than tabs and line breaks.` |
| 10 | `issue_date`, then `expiration_date` | 400 `issue_date must be a date in epoch milliseconds.` (or `expiration_date …`) |
| 11 | `expiration_date` is not before `issue_date` | 400 `expiration_date cannot be before issue_date.` |
| 12 | `expiration_date` is given when the category requires one (`agreements_contracts`) | 400 `expiration_date is required for the category agreements_contracts.` |
| 13 | `links` is a list of at most 20 | 400 `links must be a list of at most 20 links.` |
| 14 | Each link is an object with only `entity_type` and `entity_id` | 400 `Unknown or read-only fields: <fields>.` for another field, otherwise the message of row 15 |
| 15 | Each link has a known `entity_type` and an `entity_id` of 1 to 255 characters | 400 `Each link needs an entity_type of property or owner and an entity_id of 1 to 255 characters.` |
| 16 | An owner's `entity_id` is a lower-case UUID | 400 `An owner link needs the id of the owner, in lower case.` |
| 17 | No link is given twice | 400 `Each link can only be given once.` |
| 18 | The file is in storage under `key` | 400 `The file was not found. Upload it again.` |
| 19 | The stored type is one of the upload types | 400 `Only PDF, DOC, DOCX, TXT, JPG and PNG files can be uploaded. Choose a file of one of these types.` |
| 20 | The stored size is 1 byte to 5 MB | 400 `An empty file cannot be uploaded. Choose a file that has content.` or `A document can be at most 5 MB. Choose a smaller file.` |
| 21 | The stored type has the extension of `key` | 400 `The file in storage does not have the type of its name. Upload it again.` |
| 22 | Every linked property and owner belongs to the caller's host | 400 `A linked property or owner was not found.` The same answer for a missing id and another host's id |
| 23 | The file is not saved as a document yet | 409 `This file is already saved as a document.` |
| 24 | No concurrent change, after the retries | 409 `This document could not be saved because something changed at the same time. Try again.` |
| 25 | `DOCUMENTS_BUCKET` is set, and storage answers | 500 `Something went wrong, please contact support.` Any storage error other than "not found", such as `403`, is logged and answers `500` |

Row 2 is `parseBody` in the controller, which also answers it for a missing body. Rows 3 to 17 are `validateCreateDocument`, rows 18 to 21 are `confirmUploadedFile`, and rows 22 to 24 are `DocumentRepository.saveDocument`. Row 18 depends on the Lambda's permission to list the bucket, see the design notes in [documents.md](./documents.md#design-notes).

## Response

`201`, with the rows as they are stored:

```json
{
  "document": {
    "id": "String (uuid)",
    "host_id": "String",
    "title": "String",
    "description": "String | null",
    "category": "String",
    "status": "active",
    "visibility": "internal",
    "review_status": null,
    "current_version_id": "String (uuid, equal to version.id)",
    "issue_date": "Number | null",
    "expiration_date": "Number | null",
    "created_by": "String (the host)",
    "created_at": "Number",
    "updated_at": "Number",
    "archived_at": null,
    "deleted_at": null
  },
  "version": {
    "id": "String (the uuid in key)",
    "document_id": "String (uuid)",
    "host_id": "String",
    "version_number": 1,
    "storage_key": "String (key)",
    "file_name": "String",
    "mime_type": "String (from storage)",
    "file_size": "Number (from storage)",
    "checksum": null,
    "uploaded_by": "String (the host)",
    "change_description": null,
    "created_at": "Number"
  },
  "links": [
    {
      "id": "String (uuid)",
      "document_id": "String (uuid)",
      "host_id": "String",
      "entity_type": "property | owner",
      "entity_id": "String",
      "created_by": "String (the host)",
      "created_at": "Number"
    }
  ]
}
```

Every time in one save is the same clock value. The save also writes one `document_activity` row with `action` `DOCUMENT_CREATED`, `actor_id` the host and `details` `null`; it is not returned.

## Errors

| Status | When |
| ------ | ---- |
| 400 | Rows 2 to 22 |
| 401 | No token, or Cognito refuses it |
| 403 | The caller is not a `Host` or `Admin` |
| 409 | Rows 23 and 24. Saving the same `key` again never creates a second document |
| 500 | Row 25, or any other unexpected error. Details are logged, never returned |
