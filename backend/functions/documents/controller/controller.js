import { UploadService } from "../business/service/uploadService.js";
import { DocumentService } from "../business/service/documentService.js";
import { AuthManager } from "../auth/authManager.js";
import { BadRequestException } from "../util/exception/badRequestException.js";
import { ForbiddenException } from "../util/exception/forbiddenException.js";
import { errorResponse, respond } from "../util/http/response.js";

const DOCUMENT_MANAGER_GROUPS = Object.freeze(["Host", "Admin"]);
const FORBIDDEN_MESSAGE = "You must be a Host or Admin to manage documents.";
const INVALID_JSON_MESSAGE = "Request body must be valid JSON.";

const readAuthorizationHeader = (event) => event.headers?.Authorization || event.headers?.authorization;

const readBodyText = (event) =>
  event.isBase64Encoded === true ? Buffer.from(event.body, "base64").toString("utf8") : event.body;

const parseBody = (event) => {
  if (event.body === undefined || event.body === null) {
    throw new BadRequestException(INVALID_JSON_MESSAGE);
  }
  try {
    return JSON.parse(readBodyText(event));
  } catch {
    throw new BadRequestException(INVALID_JSON_MESSAGE);
  }
};

export class Controller {
  constructor({
    uploadService = new UploadService(),
    documentService = new DocumentService(),
    authManager = new AuthManager(),
  } = {}) {
    this.uploadService = uploadService;
    this.documentService = documentService;
    this.authManager = authManager;
  }

  async authorize(event) {
    const { userId, role } = await this.authManager.getUser(readAuthorizationHeader(event));
    if (DOCUMENT_MANAGER_GROUPS.includes(role)) {
      return userId;
    }
    throw new ForbiddenException(FORBIDDEN_MESSAGE);
  }

  async getUploadUrl(event) {
    try {
      const hostId = await this.authorize(event);
      const { fileType, fileSize } = event.queryStringParameters ?? {};
      return respond(200, await this.uploadService.createUploadUrl(hostId, fileType, fileSize));
    } catch (error) {
      return errorResponse(error);
    }
  }

  async listDocuments(event) {
    try {
      const hostId = await this.authorize(event);
      return respond(200, await this.documentService.listDocuments(hostId, event.queryStringParameters ?? {}));
    } catch (error) {
      return errorResponse(error);
    }
  }

  async getViewUrl(event) {
    try {
      const hostId = await this.authorize(event);
      return respond(200, await this.documentService.getViewUrl(hostId, event.queryStringParameters ?? {}));
    } catch (error) {
      return errorResponse(error);
    }
  }

  async createDocument(event) {
    try {
      const hostId = await this.authorize(event);
      const body = parseBody(event);
      return respond(201, await this.documentService.createDocument(hostId, body));
    } catch (error) {
      return errorResponse(error);
    }
  }

  async changeState(event, serviceMethod) {
    try {
      const hostId = await this.authorize(event);
      return respond(200, await this.documentService[serviceMethod](hostId, event.queryStringParameters ?? {}));
    } catch (error) {
      return errorResponse(error);
    }
  }

  async archiveDocument(event) {
    return await this.changeState(event, "archiveDocument");
  }

  async unarchiveDocument(event) {
    return await this.changeState(event, "unarchiveDocument");
  }

  async deleteDocument(event) {
    return await this.changeState(event, "deleteDocument");
  }
}
