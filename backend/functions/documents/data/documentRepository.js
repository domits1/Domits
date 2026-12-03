import Database from "database";
import { Document } from "database/models/Document";
import { Document_Activity } from "database/models/Document_Activity";
import { Document_Relationship } from "database/models/Document_Relationship";
import { Document_Version } from "database/models/Document_Version";
import { Property } from "database/models/Property";
import { Property_Owner } from "database/models/Property_Owner";
import { In } from "typeorm";
import { isDsqlConflict, withDsqlRetry } from "../.shared/dsqlRetry.js";
import { ConflictException } from "../util/exception/conflictException.js";

const PESSIMISTIC_WRITE = Object.freeze({ mode: "pessimistic_write" });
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

export class DocumentRepository {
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
}
