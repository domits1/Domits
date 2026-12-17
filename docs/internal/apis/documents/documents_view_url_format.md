# Documents API: GET view-url

Back to the [Documents API](./documents.md).

Status: **In Development.** The route is `Controller.getViewUrl`, which calls `DocumentService.getViewUrl`; the database reads are `DocumentRepository.findDocumentWithCurrentVersion`, and the link is signed by `StorageRepository.createViewUrl`.

Gives a five-minute link to open or download the current file of one of the caller's documents, archived or not. A deleted document has no link. The link is a signed S3 `GET` of the stored file; S3 answers it with a `Content-Disposition` header that carries the file name as it was saved.

## Request

`GET {baseUrl}?action=view-url&id={document id}`

`GET {baseUrl}?action=view-url&id={document id}&disposition=attachment`

Headers: `Authorization: <Cognito access token>`, without a `Bearer` prefix.

| Parameter | Required | Meaning |
| --------- | -------- | ------- |
| `action` | Yes | `view-url` |
| `id` | Yes | The `id` of the document, as the [list](./documents_list_format.md) returns it: a lower-case UUID |
| `disposition` | No | `inline` to open the file in the browser, `attachment` to download it. Absent: `inline` |

Any other parameter is refused, including `hostId`, `key` and `version_id`. The host is always the caller, and the file is always the document's current version.

## Checks

The checks run in this order. The first that fails answers.

| # | Check | Answer |
| - | ----- | ------ |
| 1 | The [authorization](./documents.md#security--authorization) | `401` or `403` |
| 2 | Only the parameters above are given | 400 `Unknown query parameters: <parameters>.` |
| 3 | `id` is a lower-case UUID | 400 `id must be the id of a document, in lower case.` |
| 4 | `disposition`, when given, is `inline` or `attachment` | 400 `disposition must be inline or attachment.` |
| 5 | The document is the caller's and is not deleted. An archived document passes | 404 `The document was not found.` |
| 6 | The document has a current version, and that version row exists for the caller's host | 404 `This document has no file to open.` |
| 7 | `DOCUMENTS_BUCKET` is set | 500 `Something went wrong, please contact support.` |

Rows 2 to 4 are `validateViewUrlQuery` in `business/validation/documentQueryValidator.js`. It also refuses an `action` other than `view-url` (`action must be view-url.`), which the router never lets through.

Row 5 gives the same answer for a document that does not exist, one of another host, and one that is deleted, so the answer does not reveal whether an id exists.

Archived documents can be opened and downloaded, decided on 2026-12-15 pending product confirmation: archiving puts a document aside, it does not take the file away. Until 2026-12-15 an archived document answered `404`.

Rows 5 and 6 do not check that the file is still in storage. If it is not, the link opens an S3 error page. Nothing in the API deletes files: a [delete](./documents_archive_delete_format.md) is soft and keeps the file.

## Response

`200`:

```json
{
  "url": "String (https, signed, valid for 300 seconds)"
}
```

- The link is signed for `GET` of the version's `storage_key` in `DOCUMENTS_BUCKET`, with `X-Amz-Expires=300`. After five minutes S3 refuses it with `403`; ask for a new link.
- The link carries `response-content-disposition`, so S3 answers with `<inline|attachment>; filename="<ASCII name>"; filename*=UTF-8''<percent-encoded name>`. In the ASCII name, `"`, `\` and non-ASCII characters are replaced by `_`; the UTF-8 name is the exact `file_name` of the version.
- The content type is the one stored with the file, which create checked against the upload types.
- The link carries no checksum parameter. See the Checksums row in [Setup outside this repository](./documents.md#setup-outside-this-repository).
- Opening a link writes no activity row. A `DOCUMENT_VIEWED` action is deferred to the route that reads the activity log.

## Errors

| Status | When |
| ------ | ---- |
| 400 | Rows 2 to 4 |
| 401 | No token, or Cognito refuses it |
| 403 | The caller is not a `Host` or `Admin` |
| 404 | Rows 5 and 6 |
| 500 | Row 7, the database cannot be reached, or any other unexpected error. Details are logged, never returned |
