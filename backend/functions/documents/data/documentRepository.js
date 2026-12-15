import Database from "database";
import { Document } from "database/models/Document";
import { Document_Activity } from "database/models/Document_Activity";
import { Document_Relationship } from "database/models/Document_Relationship";
import { Document_Version } from "database/models/Document_Version";
import { Property } from "database/models/Property";
import { Property_Owner } from "database/models/Property_Owner";
import { In, IsNull, Not } from "typeorm";
import { isDsqlConflict, withDsqlRetry } from "../.shared/dsqlRetry.js";
import { ConflictException } from "../util/exception/conflictException.js";

const PESSIMISTIC_WRITE = Object.freeze({ mode: "pessimistic_write" });
const DOCUMENT_ORDER = Object.freeze({ created_at: "DESC", id: "DESC" });
const LINK_ORDER = Object.freeze({ created_at: "ASC", id: "ASC" });
const noDocuments = () => ({ documents: [], versions: [], links: [] });
const UNIQUE_VIOLATION_CODE = "23505";
const ALREADY_SAVED_MESSAGE = "This file is already saved as a document.";
const CONCURRENT_CHANGE_MESSAGE =
  "This document could not be saved because something changed at the same time. Try again.";

const isUniqueViolation = (error) =>
  error?.code === UNIQUE_VIOLATION_CODE || error?.driverError?.code === UNIQUE_VIOLATION_CODE;

const lockLinked = async (manager, entity, ids, where) => {
  if (ids.length === 0) {
    return [];
  }
  return await manager.getRepository(entity).find({
    select: { id: true },
    where: { id: In(ids), ...where },
    lock: PESSIMISTIC_WRITE,
  });
};

const insertRows = async (manager, entity, rows) => {
  if (rows.length === 0) {
    return [];
  }
  const result = await manager.getRepository(entity).insert(rows.map((row) => ({ ...row })));
  return rows.map((row, index) => ({ ...row, ...result.generatedMaps[index] }));
};

const writeDocument = async (manager, request) => {
  const { hostId, document, version, relationships, activity, propertyIds, ownerIds, assertLinksFound } = request;
  const properties = await lockLinked(manager, Property, propertyIds, { hostid: hostId });
  const owners = await lockLinked(manager, Property_Owner, ownerIds, { host_id: hostId });
  assertLinksFound({ properties, owners });

  const [savedDocument] = await insertRows(manager, Document, [document]);
  const [savedVersion] = await insertRows(manager, Document_Version, [version]);
  const savedLinks = await insertRows(manager, Document_Relationship, relationships);
  await insertRows(manager, Document_Activity, [activity]);
  return { document: savedDocument, version: savedVersion, links: savedLinks };
};

const findLinkedDocumentIds = async (dataSource, hostId, entity) => {
  const links = await dataSource.getRepository(Document_Relationship).find({
    select: { document_id: true },
    where: { host_id: hostId, entity_type: entity.entity_type, entity_id: entity.entity_id },
  });
  return [...new Set(links.map((link) => link.document_id))];
};

const findListedDocuments = async (dataSource, { hostId, category, archived }, documentIds) => {
  const where = { host_id: hostId, archived_at: archived ? Not(IsNull()) : IsNull(), deleted_at: IsNull() };
  if (category !== null) {
    where.category = category;
  }
  if (documentIds !== null) {
    where.id = In(documentIds);
  }
  return await dataSource.getRepository(Document).find({ where, order: DOCUMENT_ORDER });
};

const findCurrentVersions = async (dataSource, hostId, documents) => {
  const versionIds = documents.map((document) => document.current_version_id).filter((id) => id !== null);
  if (versionIds.length === 0) {
    return [];
  }
  return await dataSource.getRepository(Document_Version).find({ where: { host_id: hostId, id: In(versionIds) } });
};

const findDocumentLinks = async (dataSource, hostId, documents) =>
  await dataSource.getRepository(Document_Relationship).find({
    where: { host_id: hostId, document_id: In(documents.map((document) => document.id)) },
    order: LINK_ORDER,
  });

const findUndeletedDocument = async (dataSource, hostId, documentId) =>
  await dataSource.getRepository(Document).findOne({
    where: { id: documentId, host_id: hostId, deleted_at: IsNull() },
  });

const findVersionOf = async (dataSource, hostId, document) =>
  await dataSource.getRepository(Document_Version).findOne({
    where: { id: document.current_version_id, document_id: document.id, host_id: hostId },
  });

const changeState = async (manager, { hostId, documentId, transition }) => {
  const documents = manager.getRepository(Document);
  const document = await documents.findOne({
    where: { id: documentId, host_id: hostId, deleted_at: IsNull() },
    lock: PESSIMISTIC_WRITE,
  });
  if (!document) {
    return null;
  }
  const change = transition(document);
  if (change !== null) {
    await documents.update({ id: documentId, host_id: hostId }, change.changes);
    await insertRows(manager, Document_Activity, [change.activity]);
  }
  const current = change === null ? document : { ...document, ...change.changes };
  const versions = await findCurrentVersions(manager, hostId, [current]);
  const links = await findDocumentLinks(manager, hostId, [current]);
  return { documents: [current], versions, links };
};

export class DocumentRepository {
  async findDocumentWithCurrentVersion({ hostId, documentId }) {
    const dataSource = await Database.getInstance();
    const document = await findUndeletedDocument(dataSource, hostId, documentId);
    if (!document) {
      return { document: null, version: null };
    }
    if (document.current_version_id === null) {
      return { document, version: null };
    }
    return { document, version: await findVersionOf(dataSource, hostId, document) };
  }

  async findDocuments({ hostId, category, entity, archived }) {
    const dataSource = await Database.getInstance();
    const documentIds = entity === null ? null : await findLinkedDocumentIds(dataSource, hostId, entity);
    if (documentIds?.length === 0) {
      return noDocuments();
    }
    const documents = await findListedDocuments(dataSource, { hostId, category, archived }, documentIds);
    if (documents.length === 0) {
      return noDocuments();
    }
    const [versions, links] = await Promise.all([
      findCurrentVersions(dataSource, hostId, documents),
      findDocumentLinks(dataSource, hostId, documents),
    ]);
    return { documents, versions, links };
  }

  async saveDocument(request) {
    const dataSource = await Database.getInstance();
    try {
      return await withDsqlRetry(() => dataSource.transaction((manager) => writeDocument(manager, request)));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(ALREADY_SAVED_MESSAGE);
      }
      if (isDsqlConflict(error)) {
        throw new ConflictException(CONCURRENT_CHANGE_MESSAGE);
      }
      throw error;
    }
  }

  async changeDocumentState(request) {
    const dataSource = await Database.getInstance();
    try {
      return await withDsqlRetry(() => dataSource.transaction((manager) => changeState(manager, request)));
    } catch (error) {
      if (isDsqlConflict(error)) {
        throw new ConflictException(CONCURRENT_CHANGE_MESSAGE);
      }
      throw error;
    }
  }
}
