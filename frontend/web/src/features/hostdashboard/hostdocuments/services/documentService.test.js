import { Auth } from "aws-amplify";
import {
  DocumentApiError,
  archiveDocument,
  createDocument,
  deleteDocument,
  getUploadUrl,
  getViewUrl,
  listDocuments,
  unarchiveDocument,
  uploadFile,
} from "./documentService";
import { DOCUMENT_DISPOSITIONS } from "../utils/documentConstants";
import { LambdaApiError } from "../../services/lambdaApiRequest";

jest.mock("aws-amplify", () => ({
  Auth: {
    currentSession: jest.fn(),
  },
}));

const BASE_URL = "https://documents.example.test/default/documents";
const TOKEN = "access-token";
const OWNER_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const ORIGINAL_ENV = process.env;
const DOCUMENTS = [{ id: "document-1", links: [] }];

const sessionWith = (token) => ({ getAccessToken: () => ({ getJwtToken: () => token }) });

const jsonResponse = (status, payload) => ({
  ok: status >= 200 && status < 300,
  status,
  json: jest.fn(async () => payload),
});

const requestedUrl = () => global.fetch.mock.calls[0][0];

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV, REACT_APP_DOCUMENTS_API_URL: BASE_URL };
  Auth.currentSession.mockResolvedValue(sessionWith(TOKEN));
  global.fetch = jest.fn(async () => jsonResponse(200, { documents: DOCUMENTS }));
});

afterEach(() => {
  delete global.fetch;
});

afterAll(() => {
  process.env = ORIGINAL_ENV;
});

describe("listDocuments", () => {
  test("sends GET ?action=list with only the raw token and returns the documents", async () => {
    await expect(listDocuments()).resolves.toEqual(DOCUMENTS);

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(`${BASE_URL}?action=list`);
    expect(options).toEqual({ method: "GET", headers: { Authorization: TOKEN } });
  });

  test("sends the category and the entity filter, encoded", async () => {
    await listDocuments({ category: "agreements_contracts", entity_type: "property", entity_id: "villa 1&2" });

    expect(requestedUrl()).toBe(
      `${BASE_URL}?action=list&category=agreements_contracts&entity_type=property&entity_id=villa%201%262`
    );
  });

  test.each([
    ["undefined", undefined],
    ["null", null],
    ["empty", ""],
  ])("leaves out a filter that is %s", async (_label, value) => {
    await listDocuments({ category: value, entity_type: "owner", entity_id: OWNER_ID });

    expect(requestedUrl()).toBe(`${BASE_URL}?action=list&entity_type=owner&entity_id=${OWNER_ID}`);
  });

  test("sends no other parameter than the three filters", async () => {
    await listDocuments({ category: "insurance", hostId: "other-host", limit: 10 });

    expect(requestedUrl()).toBe(`${BASE_URL}?action=list&category=insurance`);
  });

  test("sends archived=true for the archived documents, after the other filters", async () => {
    await listDocuments({ category: "insurance", archived: true });

    expect(requestedUrl()).toBe(`${BASE_URL}?action=list&category=insurance&archived=true`);
  });

  test.each([
    ["false", false],
    ["the string true", "true"],
    ["1", 1],
    ["null", null],
  ])("leaves archived out when it is %s", async (_label, archived) => {
    await listDocuments({ archived });

    expect(requestedUrl()).toBe(`${BASE_URL}?action=list`);
  });

  test("throws a DocumentApiError with the status and the server message", async () => {
    const message = "Unknown query parameters: hostId.";
    global.fetch.mockResolvedValueOnce(jsonResponse(400, { message }));

    const failure = listDocuments();

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toBeInstanceOf(LambdaApiError);
    await expect(failure).rejects.toMatchObject({ status: 400, serverMessage: message, message });
  });

  test("names the status when the server gives no message", async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(502, {}));

    await expect(listDocuments()).rejects.toMatchObject({
      status: 502,
      serverMessage: null,
      message: "The documents request failed with status 502.",
    });
  });

  test.each([
    ["no documents field", {}],
    ["documents that is not a list", { documents: {} }],
    ["a bare list", DOCUMENTS],
  ])("throws an unreadable response for %s", async (_label, payload) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(200, payload));

    const failure = listDocuments();

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      message: "The documents service returned an unreadable response.",
      serverMessage: null,
    });
  });

  test("refuses to call the API without a signed-in session", async () => {
    Auth.currentSession.mockRejectedValue("No current user");

    const failure = listDocuments();

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      status: 401,
      serverMessage: null,
      message: "We could not read your sign-in. Please sign in again.",
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("rejects with the configuration error when the API URL is missing", async () => {
    delete process.env.REACT_APP_DOCUMENTS_API_URL;

    await expect(listDocuments()).rejects.toThrow(/REACT_APP_DOCUMENTS_API_URL is not set/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("getViewUrl", () => {
  const DOCUMENT_ID = "5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
  const VIEW_URL = "https://documents-bucket.s3.eu-north-1.amazonaws.com/file.pdf?X-Amz-Expires=300";

  beforeEach(() => {
    global.fetch = jest.fn(async () => jsonResponse(200, { url: VIEW_URL }));
  });

  test.each([
    ["inline", DOCUMENT_DISPOSITIONS.INLINE],
    ["attachment", DOCUMENT_DISPOSITIONS.ATTACHMENT],
  ])("sends GET ?action=view-url with the id and %s and returns the url", async (_label, disposition) => {
    await expect(getViewUrl(DOCUMENT_ID, disposition)).resolves.toBe(VIEW_URL);

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(`${BASE_URL}?action=view-url&id=${DOCUMENT_ID}&disposition=${disposition}`);
    expect(options).toEqual({ method: "GET", headers: { Authorization: TOKEN } });
  });

  test("encodes the id", async () => {
    await getViewUrl("a b&c", DOCUMENT_DISPOSITIONS.INLINE);

    expect(requestedUrl()).toBe(`${BASE_URL}?action=view-url&id=a%20b%26c&disposition=inline`);
  });

  test("throws a DocumentApiError that keeps the status and the server message", async () => {
    const message = "This document has no file to open.";
    global.fetch.mockResolvedValueOnce(jsonResponse(404, { message }));

    const failure = getViewUrl(DOCUMENT_ID, DOCUMENT_DISPOSITIONS.INLINE);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({ status: 404, serverMessage: message, message });
  });

  test.each([
    ["no url field", {}],
    ["a url that is not a string", { url: 42 }],
    ["an http url", { url: "http://documents-bucket.s3.amazonaws.com/file.pdf" }],
    ["a javascript: url", { url: "javascript:alert(1)" }],
  ])("throws an unreadable response for %s", async (_label, payload) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(200, payload));

    const failure = getViewUrl(DOCUMENT_ID, DOCUMENT_DISPOSITIONS.ATTACHMENT);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      status: null,
      serverMessage: null,
      message: "The documents service returned an unreadable response.",
    });
  });

  test("refuses to call the API without a signed-in session", async () => {
    Auth.currentSession.mockRejectedValue("No current user");

    await expect(getViewUrl(DOCUMENT_ID, DOCUMENT_DISPOSITIONS.INLINE)).rejects.toMatchObject({ status: 401 });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("rejects with the configuration error when the API URL is missing", async () => {
    delete process.env.REACT_APP_DOCUMENTS_API_URL;

    await expect(getViewUrl(DOCUMENT_ID, DOCUMENT_DISPOSITIONS.INLINE)).rejects.toThrow(
      /REACT_APP_DOCUMENTS_API_URL is not set/
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("getUploadUrl", () => {
  const UPLOAD_URL = "https://documents-bucket.s3.eu-north-1.amazonaws.com/documents/host-1/file.pdf?X-Amz-Expires=300";
  const KEY = "documents/host-1/5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e.pdf";
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

  beforeEach(() => {
    global.fetch = jest.fn(async () => jsonResponse(200, { uploadUrl: UPLOAD_URL, key: KEY, extra: "ignored" }));
  });

  test("sends GET ?action=upload-url with the encoded type and the size, and returns only the link and the key", async () => {
    await expect(getUploadUrl(DOCX, 2048)).resolves.toEqual({ uploadUrl: UPLOAD_URL, key: KEY });

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(
      `${BASE_URL}?action=upload-url&fileType=application%2Fvnd.openxmlformats-officedocument.wordprocessingml.document&fileSize=2048`
    );
    expect(options).toEqual({ method: "GET", headers: { Authorization: TOKEN } });
  });

  test("throws a DocumentApiError that keeps the status and the server message", async () => {
    const message = "A document can be at most 5 MB. Choose a smaller file.";
    global.fetch.mockResolvedValueOnce(jsonResponse(400, { message }));

    const failure = getUploadUrl("application/pdf", 9999999);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({ status: 400, serverMessage: message, message });
  });

  test.each([
    ["no uploadUrl", { key: KEY }],
    ["an uploadUrl that is not a string", { uploadUrl: 42, key: KEY }],
    ["an http uploadUrl", { uploadUrl: "http://documents-bucket.s3.amazonaws.com/file.pdf", key: KEY }],
    ["no key", { uploadUrl: UPLOAD_URL }],
    ["an empty key", { uploadUrl: UPLOAD_URL, key: "" }],
    ["a key that is not a string", { uploadUrl: UPLOAD_URL, key: 7 }],
  ])("throws an unreadable response for %s", async (_label, payload) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(200, payload));

    const failure = getUploadUrl("application/pdf", 10);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      status: null,
      serverMessage: null,
      message: "The documents service returned an unreadable response.",
    });
  });

  test("refuses to call the API without a signed-in session", async () => {
    Auth.currentSession.mockRejectedValue("No current user");

    await expect(getUploadUrl("application/pdf", 10)).rejects.toMatchObject({ status: 401 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("uploadFile", () => {
  const UPLOAD_URL =
    "https://documents-bucket.s3.eu-north-1.amazonaws.com/documents/host-1/file.docx?X-Amz-Expires=300";
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const file = new File(["lease"], "Lease.docx", { type: "" });

  const putResponse = (status) => ({ ok: status >= 200 && status < 300, status, json: jest.fn() });

  beforeEach(() => {
    global.fetch = jest.fn(async () => putResponse(200));
  });

  test("PUTs the file to the link with only the Content-Type it was signed for", async () => {
    await expect(uploadFile(UPLOAD_URL, file, DOCX)).resolves.toBeUndefined();

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(UPLOAD_URL);
    expect(Object.keys(options).sort()).toEqual(["body", "headers", "method"]);
    expect(options.method).toBe("PUT");
    expect(options.headers).toEqual({ "Content-Type": DOCX });
    expect(options.body).toBe(file);
  });

  test("does not read the sign-in, because the link carries its own permission", async () => {
    await uploadFile(UPLOAD_URL, file, DOCX);

    expect(Auth.currentSession).not.toHaveBeenCalled();
  });

  test.each([
    ["an expired link", 403],
    ["a storage failure", 500],
    ["a redirect", 301],
  ])("throws a DocumentApiError with the status for %s", async (_label, status) => {
    global.fetch.mockResolvedValueOnce(putResponse(status));

    const failure = uploadFile(UPLOAD_URL, file, DOCX);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      status,
      serverMessage: null,
      message: `The file upload failed with status ${status}.`,
    });
  });

  test("passes a network failure on unchanged", async () => {
    const networkError = new TypeError("Failed to fetch");
    global.fetch.mockRejectedValueOnce(networkError);

    await expect(uploadFile(UPLOAD_URL, file, DOCX)).rejects.toBe(networkError);
  });

  test("gives the abort signal of the caller to the PUT", async () => {
    const { signal } = new AbortController();

    await uploadFile(UPLOAD_URL, file, DOCX, { signal });

    expect(global.fetch.mock.calls[0][1].signal).toBe(signal);
  });

  test("passes the AbortError of an aborted PUT on unchanged", async () => {
    const abortError = new DOMException("The user aborted a request.", "AbortError");
    global.fetch.mockImplementationOnce(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(abortError));
        })
    );
    const controller = new AbortController();

    const upload = uploadFile(UPLOAD_URL, file, DOCX, { signal: controller.signal });
    controller.abort();

    await expect(upload).rejects.toBe(abortError);
  });
});

describe("createDocument", () => {
  const PAYLOAD = {
    key: "documents/host-1/5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e.pdf",
    file_name: "Lease 2026.pdf",
    category: "agreements_contracts",
    expiration_date: 1821484800000,
    links: [{ entity_type: "owner", entity_id: OWNER_ID }],
  };
  const CREATED = { id: "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", title: "Lease 2026.pdf" };

  beforeEach(() => {
    global.fetch = jest.fn(async () => jsonResponse(201, { document: CREATED, version: {}, links: [] }));
  });

  test("sends POST ?action=create with the JSON body and returns the document", async () => {
    await expect(createDocument(PAYLOAD)).resolves.toEqual(CREATED);

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(`${BASE_URL}?action=create`);
    expect(options).toEqual({
      method: "POST",
      headers: { Authorization: TOKEN, "Content-Type": "application/json" },
      body: JSON.stringify(PAYLOAD),
    });
  });

  test.each([
    [400, "The file was not found. Upload it again."],
    [409, "This file is already saved as a document."],
  ])("throws a DocumentApiError that keeps status %s and the server message", async (status, message) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(status, { message }));

    const failure = createDocument(PAYLOAD);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({ status, serverMessage: message, message });
  });

  test.each([
    ["no document field", {}],
    ["a document that is null", { document: null }],
    ["a document without an id", { document: { title: "Lease" } }],
    ["a document with an empty id", { document: { id: "" } }],
    ["a document that is a list", { document: [CREATED] }],
  ])("throws an unreadable response for %s", async (_label, payload) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(201, payload));

    const failure = createDocument(PAYLOAD);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      status: null,
      serverMessage: null,
      message: "The documents service returned an unreadable response.",
    });
  });

  test("refuses to call the API without a signed-in session", async () => {
    Auth.currentSession.mockRejectedValue("No current user");

    await expect(createDocument(PAYLOAD)).rejects.toMatchObject({ status: 401 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe.each([
  ["archiveDocument", archiveDocument, "archive"],
  ["unarchiveDocument", unarchiveDocument, "unarchive"],
  ["deleteDocument", deleteDocument, "delete"],
])("%s", (_name, change, action) => {
  const DOCUMENT_ID = "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
  const OTHER_DOCUMENT_ID = "5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
  const CHANGED = { id: DOCUMENT_ID, title: "Lease 2026", status: "archived", archived_at: 1821484800000, links: [] };

  beforeEach(() => {
    global.fetch = jest.fn(async () => jsonResponse(200, { document: CHANGED }));
  });

  test(`sends POST ?action=${action}&id= with only the raw token and no body, and returns the document`, async () => {
    await expect(change(DOCUMENT_ID)).resolves.toEqual(CHANGED);

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(`${BASE_URL}?action=${action}&id=${DOCUMENT_ID}`);
    expect(options).toEqual({ method: "POST", headers: { Authorization: TOKEN } });
    expect(options).not.toHaveProperty("body");
  });

  test("encodes the id", async () => {
    global.fetch.mockResolvedValueOnce(jsonResponse(200, { document: { ...CHANGED, id: "a b&c" } }));

    await change("a b&c");

    expect(requestedUrl()).toBe(`${BASE_URL}?action=${action}&id=a%20b%26c`);
  });

  test.each([
    [400, "id must be the id of a document, in lower case."],
    [404, "The document was not found."],
    [409, "This document could not be saved because something changed at the same time. Try again."],
    [403, "You must be a Host or Admin to manage documents."],
  ])("throws a DocumentApiError that keeps status %s and the server message", async (status, message) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(status, { message }));

    const failure = change(DOCUMENT_ID);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({ status, serverMessage: message, message });
  });

  test.each([
    ["no document field", {}],
    ["a document that is null", { document: null }],
    ["a document without an id", { document: { title: "Lease" } }],
    ["a document with an empty id", { document: { id: "" } }],
    ["a document that is a list", { document: [CHANGED] }],
    ["a document with another id", { document: { ...CHANGED, id: OTHER_DOCUMENT_ID } }],
  ])("throws an unreadable response for %s", async (_label, payload) => {
    global.fetch.mockResolvedValueOnce(jsonResponse(200, payload));

    const failure = change(DOCUMENT_ID);

    await expect(failure).rejects.toBeInstanceOf(DocumentApiError);
    await expect(failure).rejects.toMatchObject({
      status: null,
      serverMessage: null,
      message: "The documents service returned an unreadable response.",
    });
  });

  test("refuses to call the API without a signed-in session", async () => {
    Auth.currentSession.mockRejectedValue("No current user");

    await expect(change(DOCUMENT_ID)).rejects.toMatchObject({ status: 401 });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
