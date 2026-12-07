import { Auth } from "aws-amplify";
import { DocumentApiError, listDocuments } from "./documentService";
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
