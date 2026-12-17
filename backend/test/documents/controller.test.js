import { Controller } from "../../functions/documents/controller/controller.js";
import { BadRequestException } from "../../functions/documents/util/exception/badRequestException.js";
import { ConflictException } from "../../functions/documents/util/exception/conflictException.js";
import { NotFoundException } from "../../functions/documents/util/exception/notFoundException.js";
import { UnauthorizedException } from "../../functions/documents/util/exception/unauthorizedException.js";

const TOKEN_USER = "token-user-1";
const UPLOAD = Object.freeze({ uploadUrl: "https://signed.example/upload", key: "documents/token-user-1/a.pdf" });
const GENERIC_ERROR = { message: "Something went wrong, please contact support." };

const uploadEvent = ({ headers = { Authorization: "access-token-1" }, query = {} } = {}) => ({
  httpMethod: "GET",
  headers,
  queryStringParameters: { action: "upload-url", fileType: "application/pdf", fileSize: "4096", ...query },
});

const SAVED = Object.freeze({ document: { id: "document-1" }, version: { id: "version-1" }, links: [] });
const CREATE_BODY = Object.freeze({ key: "documents/token-user-1/a.pdf", file_name: "a.pdf", category: "insurance" });
const INVALID_JSON = { message: "Request body must be valid JSON." };
const LISTED = Object.freeze({ documents: [{ id: "document-1", links: [] }] });

const VIEW_URL = Object.freeze({ url: "https://signed.example/view" });
const DOCUMENT_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";

const viewEvent = ({ headers = { Authorization: "access-token-1" }, query = {} } = {}) => ({
  httpMethod: "GET",
  headers,
  queryStringParameters: { action: "view-url", id: DOCUMENT_ID, ...query },
});

const listEvent = ({ headers = { Authorization: "access-token-1" }, query = {} } = {}) => ({
  httpMethod: "GET",
  headers,
  queryStringParameters: { action: "list", ...query },
});

const createEvent = ({ headers = { Authorization: "access-token-1" }, body = JSON.stringify(CREATE_BODY) } = {}) => ({
  httpMethod: "POST",
  headers,
  queryStringParameters: { action: "create" },
  body,
});

const CHANGED = Object.freeze({ document: { id: DOCUMENT_ID, status: "archived", links: [] } });

const controllerFor = ({
  role = "Host",
  getUser,
  createUploadUrl,
  createDocument,
  listDocuments,
  getViewUrl,
  stateChange = {},
} = {}) => {
  const authManager = { getUser: getUser ?? jest.fn().mockResolvedValue({ userId: TOKEN_USER, role }) };
  const uploadService = { createUploadUrl: createUploadUrl ?? jest.fn().mockResolvedValue(UPLOAD) };
  const documentService = {
    createDocument: createDocument ?? jest.fn().mockResolvedValue(SAVED),
    listDocuments: listDocuments ?? jest.fn().mockResolvedValue(LISTED),
    getViewUrl: getViewUrl ?? jest.fn().mockResolvedValue(VIEW_URL),
    archiveDocument: stateChange.archiveDocument ?? jest.fn().mockResolvedValue(CHANGED),
    unarchiveDocument: stateChange.unarchiveDocument ?? jest.fn().mockResolvedValue(CHANGED),
    deleteDocument: stateChange.deleteDocument ?? jest.fn().mockResolvedValue(CHANGED),
  };
  const controller = new Controller({ authManager, uploadService, documentService });
  return { controller, authManager, uploadService, documentService };
};

const bodyOf = (response) => JSON.parse(response.body);

afterEach(() => jest.restoreAllMocks());

describe("GET upload-url", () => {
  test.each(["Host", "Admin"])("gives a %s an upload link for their own folder", async (role) => {
    const { controller, authManager, uploadService } = controllerFor({ role });

    const response = await controller.getUploadUrl(uploadEvent());

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual(UPLOAD);
    expect(authManager.getUser).toHaveBeenCalledWith("access-token-1");
    expect(uploadService.createUploadUrl).toHaveBeenCalledWith(TOKEN_USER, "application/pdf", "4096");
  });

  it("takes the host from the token, whatever host the query names", async () => {
    const { controller, uploadService } = controllerFor();
    const query = { hostId: "other-host", host_id: "other-host", asHostId: "other-host", userId: "other-host" };

    await controller.getUploadUrl(uploadEvent({ query }));

    expect(uploadService.createUploadUrl).toHaveBeenCalledTimes(1);
    expect(uploadService.createUploadUrl.mock.calls[0][0]).toBe(TOKEN_USER);
  });

  it("reads a lower-case authorization header", async () => {
    const { controller, authManager } = controllerFor();

    await controller.getUploadUrl(uploadEvent({ headers: { authorization: "access-token-2" } }));

    expect(authManager.getUser).toHaveBeenCalledWith("access-token-2");
  });

  test.each([null, "Guest", "Owner", "host", "ADMIN", "Admin ", "General Manager"])(
    "answers 403 to the group %p and asks for no link",
    async (role) => {
      const { controller, uploadService } = controllerFor({ role });

      const response = await controller.getUploadUrl(uploadEvent());

      expect(response.statusCode).toBe(403);
      expect(bodyOf(response)).toEqual({ message: "You must be a Host or Admin to manage documents." });
      expect(uploadService.createUploadUrl).not.toHaveBeenCalled();
    }
  );

  it("answers 401 when the token is refused, and asks for no link", async () => {
    const getUser = jest.fn().mockRejectedValue(new UnauthorizedException("Invalid or expired authorization token."));
    const { controller, uploadService } = controllerFor({ getUser });

    const response = await controller.getUploadUrl(uploadEvent({ headers: {} }));

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)).toEqual({ message: "Invalid or expired authorization token." });
    expect(uploadService.createUploadUrl).not.toHaveBeenCalled();
  });

  it("passes a refused file on with its reason", async () => {
    const createUploadUrl = jest.fn().mockRejectedValue(new BadRequestException("An empty file cannot be uploaded."));
    const { controller } = controllerFor({ createUploadUrl });

    const response = await controller.getUploadUrl(uploadEvent());

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)).toEqual({ message: "An empty file cannot be uploaded." });
  });

  it("logs a missing bucket setting and answers only the generic message", async () => {
    const failure = new Error("DOCUMENTS_BUCKET is not set");
    const createUploadUrl = jest.fn().mockRejectedValue(failure);
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const { controller } = controllerFor({ createUploadUrl });

    const response = await controller.getUploadUrl(uploadEvent());

    expect(response.statusCode).toBe(500);
    expect(bodyOf(response)).toEqual(GENERIC_ERROR);
    expect(log).toHaveBeenCalledWith(failure);
  });

  it("answers CORS headers with every response", async () => {
    const { controller } = controllerFor({ role: "Guest" });

    const response = await controller.getUploadUrl(uploadEvent());

    expect(response.headers).toMatchObject({ "Access-Control-Allow-Origin": "*" });
  });
});

describe("POST create", () => {
  test.each(["Host", "Admin"])("saves a document for a %s and answers 201 with the saved rows", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller.createDocument(createEvent());

    expect(response.statusCode).toBe(201);
    expect(bodyOf(response)).toEqual(SAVED);
    expect(documentService.createDocument).toHaveBeenCalledWith(TOKEN_USER, CREATE_BODY);
  });

  it("hands the host from the token and the body as sent to the service", async () => {
    const { controller, documentService } = controllerFor();
    const body = { ...CREATE_BODY, host_id: "other-host" };

    await controller.createDocument(createEvent({ body: JSON.stringify(body) }));

    expect(documentService.createDocument).toHaveBeenCalledWith(TOKEN_USER, body);
  });

  test.each([undefined, null, "", "{", "not json", "{'key': 1}"])(
    "answers 400 to the body %p without calling the service",
    async (body) => {
      const { controller, documentService } = controllerFor();

      const response = await controller.createDocument({ ...createEvent(), body });

      expect(response.statusCode).toBe(400);
      expect(bodyOf(response)).toEqual(INVALID_JSON);
      expect(documentService.createDocument).not.toHaveBeenCalled();
    }
  );

  test.each([
    ["[]", []],
    ["5", 5],
    ['"text"', "text"],
    ["null", null],
  ])("hands the valid JSON %s to the service, which refuses what is not an object", async (body, parsed) => {
    const { controller, documentService } = controllerFor();

    await controller.createDocument(createEvent({ body }));

    expect(documentService.createDocument).toHaveBeenCalledWith(TOKEN_USER, parsed);
  });

  it("decodes a body that API Gateway sent base64-encoded", async () => {
    const { controller, documentService } = controllerFor();
    const body = Buffer.from(JSON.stringify(CREATE_BODY), "utf8").toString("base64");

    const response = await controller.createDocument({ ...createEvent({ body }), isBase64Encoded: true });

    expect(response.statusCode).toBe(201);
    expect(documentService.createDocument).toHaveBeenCalledWith(TOKEN_USER, CREATE_BODY);
  });

  test.each([Buffer.from("not json", "utf8").toString("base64"), JSON.stringify(CREATE_BODY)])(
    "answers 400 to the base64-flagged body %p that does not decode to JSON",
    async (body) => {
      const { controller, documentService } = controllerFor();

      const response = await controller.createDocument({ ...createEvent({ body }), isBase64Encoded: true });

      expect(response.statusCode).toBe(400);
      expect(bodyOf(response)).toEqual(INVALID_JSON);
      expect(documentService.createDocument).not.toHaveBeenCalled();
    }
  );

  it("answers 401 before it reads the body", async () => {
    const getUser = jest.fn().mockRejectedValue(new UnauthorizedException("No authorization token provided."));
    const { controller, documentService } = controllerFor({ getUser });

    const response = await controller.createDocument(createEvent({ headers: {}, body: "{" }));

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)).toEqual({ message: "No authorization token provided." });
    expect(documentService.createDocument).not.toHaveBeenCalled();
  });

  it("answers 403 before it reads the body", async () => {
    const { controller, documentService } = controllerFor({ role: "Guest" });

    const response = await controller.createDocument(createEvent({ body: "{" }));

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)).toEqual({ message: "You must be a Host or Admin to manage documents." });
    expect(documentService.createDocument).not.toHaveBeenCalled();
  });

  test.each([
    [new BadRequestException("A linked property or owner was not found."), 400],
    [new ConflictException("This file is already saved as a document."), 409],
  ])("passes %p on with status %p", async (refusal, statusCode) => {
    const { controller } = controllerFor({ createDocument: jest.fn().mockRejectedValue(refusal) });

    const response = await controller.createDocument(createEvent());

    expect(response.statusCode).toBe(statusCode);
    expect(bodyOf(response)).toEqual({ message: refusal.message });
  });

  it("logs an unexpected failure and answers only the generic message", async () => {
    const failure = new Error("connection terminated unexpectedly");
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const { controller } = controllerFor({ createDocument: jest.fn().mockRejectedValue(failure) });

    const response = await controller.createDocument(createEvent());

    expect(response.statusCode).toBe(500);
    expect(bodyOf(response)).toEqual(GENERIC_ERROR);
    expect(log).toHaveBeenCalledWith(failure);
  });
});

describe("GET list", () => {
  test.each(["Host", "Admin"])("lists a %s's own documents", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller.listDocuments(listEvent({ query: { category: "insurance" } }));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual(LISTED);
    expect(documentService.listDocuments).toHaveBeenCalledWith(TOKEN_USER, { action: "list", category: "insurance" });
  });

  it("takes the host from the token and hands the query as sent to the service", async () => {
    const { controller, documentService } = controllerFor();
    const query = { hostId: "other-host" };

    await controller.listDocuments(listEvent({ query }));

    expect(documentService.listDocuments).toHaveBeenCalledWith(TOKEN_USER, { action: "list", hostId: "other-host" });
  });

  it("answers 401 and reads nothing when the token is refused", async () => {
    const getUser = jest.fn().mockRejectedValue(new UnauthorizedException("No authorization token provided."));
    const { controller, documentService } = controllerFor({ getUser });

    const response = await controller.listDocuments(listEvent({ headers: {} }));

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)).toEqual({ message: "No authorization token provided." });
    expect(documentService.listDocuments).not.toHaveBeenCalled();
  });

  test.each(["Guest", "host", null])("answers 403 to the group %p and reads nothing", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller.listDocuments(listEvent());

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)).toEqual({ message: "You must be a Host or Admin to manage documents." });
    expect(documentService.listDocuments).not.toHaveBeenCalled();
  });

  it("passes a refused query on with its reason", async () => {
    const refusal = new BadRequestException("Unknown query parameters: hostId.");
    const { controller } = controllerFor({ listDocuments: jest.fn().mockRejectedValue(refusal) });

    const response = await controller.listDocuments(listEvent({ query: { hostId: "other-host" } }));

    expect(response.statusCode).toBe(400);
    expect(bodyOf(response)).toEqual({ message: "Unknown query parameters: hostId." });
  });

  it("logs an unexpected failure and answers only the generic message", async () => {
    const failure = new Error("connection terminated unexpectedly");
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const { controller } = controllerFor({ listDocuments: jest.fn().mockRejectedValue(failure) });

    const response = await controller.listDocuments(listEvent());

    expect(response.statusCode).toBe(500);
    expect(bodyOf(response)).toEqual(GENERIC_ERROR);
    expect(log).toHaveBeenCalledWith(failure);
  });
});

describe("GET view-url", () => {
  test.each(["Host", "Admin"])("gives a %s a link to one of their documents", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller.getViewUrl(viewEvent({ query: { disposition: "attachment" } }));

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual(VIEW_URL);
    expect(documentService.getViewUrl).toHaveBeenCalledWith(TOKEN_USER, {
      action: "view-url",
      id: DOCUMENT_ID,
      disposition: "attachment",
    });
  });

  it("answers 401 and signs nothing when the token is refused", async () => {
    const getUser = jest.fn().mockRejectedValue(new UnauthorizedException("No authorization token provided."));
    const { controller, documentService } = controllerFor({ getUser });

    const response = await controller.getViewUrl(viewEvent({ headers: {} }));

    expect(response.statusCode).toBe(401);
    expect(documentService.getViewUrl).not.toHaveBeenCalled();
  });

  test.each(["Guest", "host", null])("answers 403 to the group %p and signs nothing", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller.getViewUrl(viewEvent());

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)).toEqual({ message: "You must be a Host or Admin to manage documents." });
    expect(documentService.getViewUrl).not.toHaveBeenCalled();
  });

  it("passes a missing document on as 404 with its reason", async () => {
    const getViewUrl = jest.fn().mockRejectedValue(new NotFoundException("The document was not found."));
    const { controller } = controllerFor({ getViewUrl });

    const response = await controller.getViewUrl(viewEvent());

    expect(response.statusCode).toBe(404);
    expect(bodyOf(response)).toEqual({ message: "The document was not found." });
  });

  it("answers only the generic message when signing fails", async () => {
    const getViewUrl = jest.fn().mockRejectedValue(new Error("DOCUMENTS_BUCKET is not set"));
    const { controller } = controllerFor({ getViewUrl });
    jest.spyOn(console, "error").mockImplementation(() => {});

    const response = await controller.getViewUrl(viewEvent());

    expect(response.statusCode).toBe(500);
    expect(bodyOf(response)).toEqual(GENERIC_ERROR);
  });
});

describe.each([
  ["archive", "archiveDocument"],
  ["unarchive", "unarchiveDocument"],
  ["delete", "deleteDocument"],
])("POST %s", (action, method) => {
  const stateEvent = ({ headers = { Authorization: "access-token-1" }, query = {} } = {}) => ({
    httpMethod: "POST",
    headers,
    queryStringParameters: { action, id: DOCUMENT_ID, ...query },
  });

  const rejectingWith = (error) => ({ [method]: jest.fn().mockRejectedValue(error) });

  test.each(["Host", "Admin"])("changes a %s's own document and answers 200 with it", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller[method](stateEvent());

    expect(response.statusCode).toBe(200);
    expect(bodyOf(response)).toEqual(CHANGED);
    expect(documentService[method]).toHaveBeenCalledWith(TOKEN_USER, { action, id: DOCUMENT_ID });
  });

  it("takes the host from the token and hands the query as sent to the service", async () => {
    const { controller, documentService } = controllerFor();

    await controller[method](stateEvent({ query: { hostId: "other-host" } }));

    expect(documentService[method]).toHaveBeenCalledWith(TOKEN_USER, {
      action,
      id: DOCUMENT_ID,
      hostId: "other-host",
    });
  });

  it("answers 401 and changes nothing when the token is refused", async () => {
    const getUser = jest.fn().mockRejectedValue(new UnauthorizedException("No authorization token provided."));
    const { controller, documentService } = controllerFor({ getUser });

    const response = await controller[method](stateEvent({ headers: {} }));

    expect(response.statusCode).toBe(401);
    expect(bodyOf(response)).toEqual({ message: "No authorization token provided." });
    expect(documentService[method]).not.toHaveBeenCalled();
  });

  test.each(["Guest", "host", null])("answers 403 to the group %p and changes nothing", async (role) => {
    const { controller, documentService } = controllerFor({ role });

    const response = await controller[method](stateEvent());

    expect(response.statusCode).toBe(403);
    expect(bodyOf(response)).toEqual({ message: "You must be a Host or Admin to manage documents." });
    expect(documentService[method]).not.toHaveBeenCalled();
  });

  test.each([
    [400, new BadRequestException("id must be the id of a document, in lower case.")],
    [404, new NotFoundException("The document was not found.")],
    [409, new ConflictException("This document could not be saved because something changed at the same time.")],
  ])("passes a %i from the service on with its reason", async (statusCode, error) => {
    const { controller } = controllerFor({ stateChange: rejectingWith(error) });

    const response = await controller[method](stateEvent());

    expect(response.statusCode).toBe(statusCode);
    expect(bodyOf(response)).toEqual({ message: error.message });
  });

  it("logs an unexpected failure and answers only the generic message", async () => {
    const failure = new Error("connection terminated unexpectedly");
    const log = jest.spyOn(console, "error").mockImplementation(() => {});
    const { controller } = controllerFor({ stateChange: rejectingWith(failure) });

    const response = await controller[method](stateEvent());

    expect(response.statusCode).toBe(500);
    expect(bodyOf(response)).toEqual(GENERIC_ERROR);
    expect(log).toHaveBeenCalledWith(failure);
  });
});
