import { randomUUID } from "node:crypto";
import { validateCreateDocument } from "../validation/documentValidator.js";
import {
  validateDocumentChangeQuery,
  validateListDocumentsQuery,
  validateViewUrlQuery,
} from "../validation/documentQueryValidator.js";
import { confirmUploadedFile } from "./uploadConfirmation.js";
import { StorageRepository } from "../../data/storageRepository.js";
import { DocumentRepository } from "../../data/documentRepository.js";
import { BadRequestException } from "../../util/exception/badRequestException.js";
import { NotFoundException } from "../../util/exception/notFoundException.js";
import { toListedDocuments } from "../../util/mapping/listedDocument.js";
import {
  ACTIVE_DOCUMENT_STATUS,
  ARCHIVED_DOCUMENT_STATUS,
  DELETED_DOCUMENT_STATUS,
  DOCUMENT_ARCHIVED_ACTION,
  DOCUMENT_CREATED_ACTION,
  DOCUMENT_DELETED_ACTION,
  DOCUMENT_UNARCHIVED_ACTION,
  OWNER_ENTITY_TYPE,
  PROPERTY_ENTITY_TYPE,
} from "../../util/constant/documentConstants.js";

const FIRST_VERSION_NUMBER = 1;
const LINK_NOT_FOUND_MESSAGE = "A linked property or owner was not found.";
const DOCUMENT_NOT_FOUND_MESSAGE = "The document was not found.";
const NO_FILE_MESSAGE = "This document has no file to open.";

const idsOfType = (links, entityType) =>
  links.filter((link) => link.entity_type === entityType).map((link) => link.entity_id);

const assertEveryLinkFound =
  (propertyIds, ownerIds) =>
  ({ properties, owners }) => {
    const isEveryLinkFound = properties.length === propertyIds.length && owners.length === ownerIds.length;
    if (!isEveryLinkFound) {
      throw new BadRequestException(LINK_NOT_FOUND_MESSAGE);
    }
  };

const isArchived = (document) => document.archived_at !== null;

const ARCHIVE = Object.freeze({
  routeAction: "archive",
  activityAction: DOCUMENT_ARCHIVED_ACTION,
  changesOf: (document, now) =>
    isArchived(document) ? null : { status: ARCHIVED_DOCUMENT_STATUS, archived_at: now, updated_at: now },
});

const UNARCHIVE = Object.freeze({
  routeAction: "unarchive",
  activityAction: DOCUMENT_UNARCHIVED_ACTION,
  changesOf: (document, now) =>
    isArchived(document) ? { status: ACTIVE_DOCUMENT_STATUS, archived_at: null, updated_at: now } : null,
});

const DELETE = Object.freeze({
  routeAction: "delete",
  activityAction: DOCUMENT_DELETED_ACTION,
  changesOf: (_document, now) => ({ status: DELETED_DOCUMENT_STATUS, deleted_at: now, updated_at: now }),
});

const transitionFor = (stateChange, hostId, now) => (document) => {
  const changes = stateChange.changesOf(document, now);
  if (changes === null) {
    return null;
  }
  return {
    changes,
    activity: {
      document_id: document.id,
      host_id: hostId,
      actor_id: hostId,
      action: stateChange.activityAction,
      details: null,
      created_at: now,
    },
  };
};

export class DocumentService {
  constructor({
    storageRepository = new StorageRepository(),
    documentRepository = new DocumentRepository(),
    clock = Date.now,
    newId = randomUUID,
  } = {}) {
    this.storageRepository = storageRepository;
    this.documentRepository = documentRepository;
    this.clock = clock;
    this.newId = newId;
  }

  async listDocuments(hostId, query) {
    const { category, entity, archived } = validateListDocumentsQuery(query);
    const found = await this.documentRepository.findDocuments({ hostId, category, entity, archived });
    return { documents: toListedDocuments(found) };
  }

  async archiveDocument(hostId, query) {
    return await this.applyStateChange(hostId, query, ARCHIVE);
  }

  async unarchiveDocument(hostId, query) {
    return await this.applyStateChange(hostId, query, UNARCHIVE);
  }

  async deleteDocument(hostId, query) {
    return await this.applyStateChange(hostId, query, DELETE);
  }

  async applyStateChange(hostId, query, stateChange) {
    const { documentId } = validateDocumentChangeQuery(stateChange.routeAction, query);
    const now = this.clock();
    const changed = await this.documentRepository.changeDocumentState({
      hostId,
      documentId,
      transition: transitionFor(stateChange, hostId, now),
    });
    if (changed === null) {
      throw new NotFoundException(DOCUMENT_NOT_FOUND_MESSAGE);
    }
    const [document] = toListedDocuments(changed);
    return { document };
  }

  async getViewUrl(hostId, query) {
    const { documentId, disposition } = validateViewUrlQuery(query);
    const { document, version } = await this.documentRepository.findDocumentWithCurrentVersion({ hostId, documentId });
    if (!document) {
      throw new NotFoundException(DOCUMENT_NOT_FOUND_MESSAGE);
    }
    if (!version) {
      throw new NotFoundException(NO_FILE_MESSAGE);
    }
    return { url: await this.storageRepository.createViewUrl(version.storage_key, version.file_name, disposition) };
  }

  async createDocument(hostId, body) {
    const fields = validateCreateDocument(body, hostId);
    const file = await confirmUploadedFile(fields.key, this.storageRepository);
    const now = this.clock();
    const documentId = this.newId();
    const propertyIds = idsOfType(fields.links, PROPERTY_ENTITY_TYPE);
    const ownerIds = idsOfType(fields.links, OWNER_ENTITY_TYPE);

    return await this.documentRepository.saveDocument({
      hostId,
      document: {
        id: documentId,
        host_id: hostId,
        title: fields.title,
        description: fields.description,
        category: fields.category,
        review_status: null,
        current_version_id: fields.version_id,
        issue_date: fields.issue_date,
        expiration_date: fields.expiration_date,
        created_by: hostId,
        created_at: now,
        updated_at: now,
        archived_at: null,
        deleted_at: null,
      },
      version: {
        id: fields.version_id,
        document_id: documentId,
        host_id: hostId,
        version_number: FIRST_VERSION_NUMBER,
        storage_key: fields.key,
        file_name: fields.file_name,
        mime_type: file.mimeType,
        file_size: file.fileSize,
        checksum: null,
        uploaded_by: hostId,
        change_description: null,
        created_at: now,
      },
      relationships: fields.links.map((link) => ({
        document_id: documentId,
        host_id: hostId,
        entity_type: link.entity_type,
        entity_id: link.entity_id,
        created_by: hostId,
        created_at: now,
      })),
      activity: {
        document_id: documentId,
        host_id: hostId,
        actor_id: hostId,
        action: DOCUMENT_CREATED_ACTION,
        details: null,
        created_at: now,
      },
      propertyIds,
      ownerIds,
      assertLinksFound: assertEveryLinkFound(propertyIds, ownerIds),
    });
  }
}
