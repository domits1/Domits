const mockGetUploadUrl = jest.fn();
const mockCreateDocument = jest.fn();
const mockListDocuments = jest.fn();
const mockGetViewUrl = jest.fn();
const mockArchiveDocument = jest.fn();
const mockUnarchiveDocument = jest.fn();
const mockDeleteDocument = jest.fn();

jest.mock("../../functions/documents/controller/controller.js", () => ({
  Controller: jest.fn().mockImplementation(() => ({
    getUploadUrl: mockGetUploadUrl,
    createDocument: mockCreateDocument,
    listDocuments: mockListDocuments,
    getViewUrl: mockGetViewUrl,
    archiveDocument: mockArchiveDocument,
    unarchiveDocument: mockUnarchiveDocument,
    deleteDocument: mockDeleteDocument,
  })),
}));

import { handler } from "../../functions/documents/index.js";

const CONTROLLER_ANSWER = Object.freeze({ statusCode: 200, headers: {}, body: "{}" });

const eventOf = (httpMethod, query) => ({
  httpMethod,
  headers: { Authorization: "access-token-1" },
  queryStringParameters: query,
});

beforeEach(() => {
  mockGetUploadUrl.mockReset();
  mockGetUploadUrl.mockResolvedValue(CONTROLLER_ANSWER);
  mockCreateDocument.mockReset();
  mockCreateDocument.mockResolvedValue(CONTROLLER_ANSWER);
  mockListDocuments.mockReset();
  mockListDocuments.mockResolvedValue(CONTROLLER_ANSWER);
  mockGetViewUrl.mockReset();
  mockGetViewUrl.mockResolvedValue(CONTROLLER_ANSWER);
  mockArchiveDocument.mockReset();
  mockArchiveDocument.mockResolvedValue(CONTROLLER_ANSWER);
  mockUnarchiveDocument.mockReset();
  mockUnarchiveDocument.mockResolvedValue(CONTROLLER_ANSWER);
  mockDeleteDocument.mockReset();
  mockDeleteDocument.mockResolvedValue(CONTROLLER_ANSWER);
});

const STATE_CHANGE_MOCKS = Object.freeze({
  archive: mockArchiveDocument,
  unarchive: mockUnarchiveDocument,
  delete: mockDeleteDocument,
});

const DOCUMENT_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";

afterEach(() => jest.restoreAllMocks());

describe("the documents router", () => {
  it("sends GET ?action=upload-url to the controller with the whole event", async () => {
    const event = eventOf("GET", { action: "upload-url", fileType: "application/pdf", fileSize: "4096" });

    await expect(handler(event)).resolves.toBe(CONTROLLER_ANSWER);
    expect(mockGetUploadUrl).toHaveBeenCalledWith(event);
    expect(mockCreateDocument).not.toHaveBeenCalled();
    expect(mockListDocuments).not.toHaveBeenCalled();
  });

  it("sends POST ?action=create to the controller with the whole event", async () => {
    const event = { ...eventOf("POST", { action: "create" }), body: JSON.stringify({ file_name: "Lease.pdf" }) };

    await expect(handler(event)).resolves.toBe(CONTROLLER_ANSWER);
    expect(mockCreateDocument).toHaveBeenCalledWith(event);
    expect(mockGetUploadUrl).not.toHaveBeenCalled();
    expect(mockListDocuments).not.toHaveBeenCalled();
  });

  it("sends GET ?action=list to the controller with the whole event", async () => {
    const event = eventOf("GET", { action: "list", category: "insurance" });

    await expect(handler(event)).resolves.toBe(CONTROLLER_ANSWER);
    expect(mockListDocuments).toHaveBeenCalledWith(event);
    expect(mockGetUploadUrl).not.toHaveBeenCalled();
    expect(mockCreateDocument).not.toHaveBeenCalled();
  });

  it("sends GET ?action=view-url to the controller with the whole event", async () => {
    const event = eventOf("GET", { action: "view-url", id: "0f1e2d3c-4b5a-4968-8776-655443322110" });

    await expect(handler(event)).resolves.toBe(CONTROLLER_ANSWER);
    expect(mockGetViewUrl).toHaveBeenCalledWith(event);
    expect(mockListDocuments).not.toHaveBeenCalled();
  });

  test.each(Object.keys(STATE_CHANGE_MOCKS))(
    "sends POST ?action=%s to its own controller method with the whole event",
    async (action) => {
      const event = eventOf("POST", { action, id: DOCUMENT_ID });

      await expect(handler(event)).resolves.toBe(CONTROLLER_ANSWER);
      for (const [otherAction, mock] of Object.entries(STATE_CHANGE_MOCKS)) {
        expect(mock).toHaveBeenCalledTimes(otherAction === action ? 1 : 0);
      }
      expect(STATE_CHANGE_MOCKS[action]).toHaveBeenCalledWith(event);
      expect(mockCreateDocument).not.toHaveBeenCalled();
    }
  );

  it("leaves the id to the controller, so POST archive without an id reaches it", async () => {
    const event = eventOf("POST", { action: "archive" });

    await expect(handler(event)).resolves.toBe(CONTROLLER_ANSWER);
    expect(mockArchiveDocument).toHaveBeenCalledWith(event);
  });

  it("answers the CORS preflight itself, for any query", async () => {
    const response = await handler(eventOf("OPTIONS", { action: "anything" }));

    expect(response.statusCode).toBe(200);
    expect(response.headers).toEqual({
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type,Authorization",
    });
    expect(mockGetUploadUrl).not.toHaveBeenCalled();
    expect(mockCreateDocument).not.toHaveBeenCalled();
    expect(mockListDocuments).not.toHaveBeenCalled();
  });

  test.each([
    ["GET without an action", "GET", null],
    ["GET with an unknown action", "GET", { action: "download-url" }],
    ["GET with an inherited property as action", "GET", { action: "toString" }],
    ["POST upload-url", "POST", { action: "upload-url" }],
    ["GET create", "GET", { action: "create" }],
    ["POST without an action", "POST", null],
    ["POST with create in another case", "POST", { action: "CREATE" }],
    ["POST with an inherited property as action", "POST", { action: "toString" }],
    ["POST list", "POST", { action: "list" }],
    ["GET with list in another case", "GET", { action: "LIST" }],
    ["PUT list", "PUT", { action: "list" }],
    ["POST view-url", "POST", { action: "view-url" }],
    ["GET with view-url in another case", "GET", { action: "VIEW-URL" }],
    ["DELETE view-url", "DELETE", { action: "view-url" }],
    ["PUT create", "PUT", { action: "create" }],
    ["PUT upload-url", "PUT", { action: "upload-url" }],
    ["PATCH upload-url", "PATCH", { action: "upload-url" }],
    ["DELETE upload-url", "DELETE", { action: "upload-url" }],
    ["an inherited property as method", "constructor", { action: "upload-url" }],
    ["no method", undefined, { action: "upload-url" }],
    ["GET archive", "GET", { action: "archive", id: DOCUMENT_ID }],
    ["GET unarchive", "GET", { action: "unarchive", id: DOCUMENT_ID }],
    ["GET delete", "GET", { action: "delete", id: DOCUMENT_ID }],
    ["DELETE delete", "DELETE", { action: "delete", id: DOCUMENT_ID }],
    ["PATCH archive", "PATCH", { action: "archive", id: DOCUMENT_ID }],
    ["PUT unarchive", "PUT", { action: "unarchive", id: DOCUMENT_ID }],
    ["POST with archive in another case", "POST", { action: "ARCHIVE", id: DOCUMENT_ID }],
    ["POST with an action that is not a route", "POST", { action: "restore", id: DOCUMENT_ID }],
    ["POST with an id but without an action", "POST", { id: DOCUMENT_ID }],
  ])("answers 405 to %s without calling the controller", async (_label, httpMethod, query) => {
    const response = await handler(eventOf(httpMethod, query));

    expect(response.statusCode).toBe(405);
    expect(JSON.parse(response.body)).toEqual({ message: "Method not allowed." });
    expect(response.headers).toMatchObject({ "Access-Control-Allow-Origin": "*" });
    expect(mockGetUploadUrl).not.toHaveBeenCalled();
    expect(mockCreateDocument).not.toHaveBeenCalled();
    expect(mockListDocuments).not.toHaveBeenCalled();
    expect(mockGetViewUrl).not.toHaveBeenCalled();
    for (const mock of Object.values(STATE_CHANGE_MOCKS)) {
      expect(mock).not.toHaveBeenCalled();
    }
  });

  it("logs an unexpected failure and answers only the generic message", async () => {
    const failure = new Error("connection reset by peer");
    mockGetUploadUrl.mockRejectedValue(failure);
    const log = jest.spyOn(console, "error").mockImplementation(() => {});

    const response = await handler(eventOf("GET", { action: "upload-url" }));

    expect(response.statusCode).toBe(500);
    expect(JSON.parse(response.body)).toEqual({ message: "Something went wrong, please contact support." });
    expect(log).toHaveBeenCalledWith(failure);
  });
});
