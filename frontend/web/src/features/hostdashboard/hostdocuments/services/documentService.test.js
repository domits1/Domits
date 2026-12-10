import { Auth } from "aws-amplify";
import { DocumentApiError, getViewUrl, listDocuments } from "./documentService";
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
