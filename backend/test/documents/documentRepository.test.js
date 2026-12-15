jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { In } = require("typeorm");
const Database = require("database").default;
const { Document } = require("database/models/Document");
const { Document_Activity } = require("database/models/Document_Activity");
const { Document_Relationship } = require("database/models/Document_Relationship");
const { Document_Version } = require("database/models/Document_Version");
const { Property } = require("database/models/Property");
const { Property_Owner } = require("database/models/Property_Owner");
const { DocumentRepository } = require("../../functions/documents/data/documentRepository.js");
const { BadRequestException } = require("../../functions/documents/util/exception/badRequestException.js");
const { ConflictException } = require("../../functions/documents/util/exception/conflictException.js");

const HOST = "host-1";
const DOCUMENT_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
const VERSION_ID = "3f2b6c1e-8a4d-4b7e-9c2f-1a2b3c4d5e6f";
const OWNER_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const NOW = 1790000000000;
const ALREADY_SAVED = "This file is already saved as a document.";
const CONCURRENT_CHANGE = "This document could not be saved because something changed at the same time. Try again.";

const DOCUMENT_ROW = Object.freeze({ id: DOCUMENT_ID, host_id: HOST, title: "Lease", current_version_id: VERSION_ID });
const VERSION_ROW = Object.freeze({ id: VERSION_ID, document_id: DOCUMENT_ID, host_id: HOST, version_number: 1 });
const PROPERTY_LINK = Object.freeze({ document_id: DOCUMENT_ID, entity_type: "property", entity_id: "property-1" });
const OWNER_LINK = Object.freeze({ document_id: DOCUMENT_ID, entity_type: "owner", entity_id: OWNER_ID });
const ACTIVITY_ROW = Object.freeze({ document_id: DOCUMENT_ID, action: "DOCUMENT_CREATED", created_at: NOW });

const conflict = () => Object.assign(new Error("change conflicts with another transaction"), { code: "40001" });

const createDataSource = ({ properties = [{ id: "property-1" }], owners = [{ id: OWNER_ID }], failures = [] } = {}) => {
  const calls = [];
  const recorder = (name, answer) =>
    jest.fn(async (...args) => {
      calls.push(name);
      return typeof answer === "function" ? answer(...args) : answer;
    });
  const generated = (map) => (rows) => ({ identifiers: [], raw: [], generatedMaps: rows.map(map) });
  const repositories = new Map([
    [Property, { find: recorder("lock properties", properties) }],
    [Property_Owner, { find: recorder("lock owners", owners) }],
    [
      Document,
      {
        insert: recorder(
          "insert document",
          generated(() => ({ status: "active", visibility: "internal" }))
        ),
      },
    ],
    [
      Document_Version,
      {
        insert: recorder(
          "insert version",
          generated(() => ({}))
        ),
      },
    ],
    [
      Document_Relationship,
      {
        insert: recorder(
          "insert links",
          generated((_row, index) => ({ id: `link-${index}` }))
        ),
      },
    ],
    [
      Document_Activity,
      {
        insert: recorder(
          "insert activity",
          generated(() => ({ id: "activity-1" }))
        ),
      },
    ],
  ]);
  const manager = { getRepository: jest.fn((entity) => repositories.get(entity)) };
  const pendingFailures = [...failures];
  const transaction = jest.fn(async (work) => {
    calls.push("begin");
    const result = await work(manager);
    const failure = pendingFailures.shift();
    if (failure) {
      throw failure;
    }
    calls.push("commit");
    return result;
  });
  Database.getInstance.mockResolvedValue({ transaction });
  return { calls, transaction, repositoryOf: (entity) => repositories.get(entity) };
};

const saveRequest = (overrides = {}) => ({
  hostId: HOST,
  document: DOCUMENT_ROW,
  version: VERSION_ROW,
  relationships: [PROPERTY_LINK, OWNER_LINK],
  activity: ACTIVITY_ROW,
  propertyIds: ["property-1"],
  ownerIds: [OWNER_ID],
  assertLinksFound: jest.fn(),
  ...overrides,
});

afterEach(() => {
  Database.getInstance.mockReset();
  jest.restoreAllMocks();
});

describe("DocumentRepository.saveDocument", () => {
  it("checks the links and writes the four tables in one transaction, in order", async () => {
    const { calls, transaction } = createDataSource();
    const request = saveRequest();
    request.assertLinksFound.mockImplementation(() => calls.push("assert links"));

    await new DocumentRepository().saveDocument(request);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      "begin",
      "lock properties",
      "lock owners",
      "assert links",
      "insert document",
      "insert version",
      "insert links",
      "insert activity",
      "commit",
    ]);
  });

  it("inserts the rows it is given", async () => {
    const { repositoryOf } = createDataSource();

    await new DocumentRepository().saveDocument(saveRequest());

    expect(repositoryOf(Document).insert).toHaveBeenCalledWith([DOCUMENT_ROW]);
    expect(repositoryOf(Document_Version).insert).toHaveBeenCalledWith([VERSION_ROW]);
    expect(repositoryOf(Document_Relationship).insert).toHaveBeenCalledWith([PROPERTY_LINK, OWNER_LINK]);
    expect(repositoryOf(Document_Activity).insert).toHaveBeenCalledWith([ACTIVITY_ROW]);
  });

  it("returns the rows with the values the database generated", async () => {
    createDataSource();

    await expect(new DocumentRepository().saveDocument(saveRequest())).resolves.toEqual({
      document: { ...DOCUMENT_ROW, status: "active", visibility: "internal" },
      version: VERSION_ROW,
      links: [
        { ...PROPERTY_LINK, id: "link-0" },
        { ...OWNER_LINK, id: "link-1" },
      ],
    });
  });

  it("locks only the caller's own properties", async () => {
    const { repositoryOf } = createDataSource();

    await new DocumentRepository().saveDocument(saveRequest({ propertyIds: ["property-1", "property-2"] }));

    expect(repositoryOf(Property).find).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: In(["property-1", "property-2"]), hostid: HOST },
      lock: { mode: "pessimistic_write" },
    });
  });

  it("locks only the caller's own owners", async () => {
    const { repositoryOf } = createDataSource();

    await new DocumentRepository().saveDocument(saveRequest());

    expect(repositoryOf(Property_Owner).find).toHaveBeenCalledWith({
      select: { id: true },
      where: { id: In([OWNER_ID]), host_id: HOST },
      lock: { mode: "pessimistic_write" },
    });
  });

  it("hands the found properties and owners to the link check, whatever their status", async () => {
    const properties = [{ id: "property-1", status: "INACTIVE" }];
    const owners = [{ id: OWNER_ID, status: "archived" }];
    createDataSource({ properties, owners });
    const request = saveRequest();

    await new DocumentRepository().saveDocument(request);

    expect(request.assertLinksFound).toHaveBeenCalledWith({ properties, owners });
  });

  it("reads and inserts no links when there are none", async () => {
    const { calls, repositoryOf } = createDataSource();
    const request = saveRequest({ relationships: [], propertyIds: [], ownerIds: [] });

    await expect(new DocumentRepository().saveDocument(request)).resolves.toMatchObject({ links: [] });

    expect(request.assertLinksFound).toHaveBeenCalledWith({ properties: [], owners: [] });
    expect(repositoryOf(Property).find).not.toHaveBeenCalled();
    expect(repositoryOf(Property_Owner).find).not.toHaveBeenCalled();
    expect(repositoryOf(Document_Relationship).insert).not.toHaveBeenCalled();
    expect(calls).toContain("insert activity");
  });

  it("writes nothing and passes the refusal on when a link is not found", async () => {
    const { calls, transaction } = createDataSource();
    const refusal = new BadRequestException("A linked property or owner was not found.");
    const request = saveRequest({
      assertLinksFound: jest.fn(() => {
        throw refusal;
      }),
    });

    await expect(new DocumentRepository().saveDocument(request)).rejects.toBe(refusal);

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls.filter((call) => call.startsWith("insert"))).toEqual([]);
  });

  test.each([
    ["on the error", Object.assign(new Error("duplicate key"), { code: "23505" })],
    ["on the driver error", Object.assign(new Error("duplicate key"), { driverError: { code: "23505" } })],
  ])("answers 409 when the key is already saved, with the code %s", async (_label, violation) => {
    const { transaction, repositoryOf } = createDataSource();
    repositoryOf(Document_Version).insert.mockRejectedValueOnce(violation);

    const outcome = new DocumentRepository().saveDocument(saveRequest());

    await expect(outcome).rejects.toBeInstanceOf(ConflictException);
    await expect(outcome).rejects.toMatchObject({ statusCode: 409, message: ALREADY_SAVED });
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("runs the transaction again after a DSQL conflict and returns the saved rows", async () => {
    const { transaction } = createDataSource({ failures: [conflict()] });

    await expect(new DocumentRepository().saveDocument(saveRequest())).resolves.toMatchObject({
      document: { id: DOCUMENT_ID },
    });
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("answers 409 already saved when the retry finds the key saved by the concurrent save", async () => {
    const { repositoryOf } = createDataSource({ failures: [conflict()] });
    repositoryOf(Document_Version)
      .insert.mockResolvedValueOnce({ generatedMaps: [{}] })
      .mockRejectedValueOnce(Object.assign(new Error("duplicate key"), { code: "23505" }));

    await expect(new DocumentRepository().saveDocument(saveRequest())).rejects.toMatchObject({
      statusCode: 409,
      message: ALREADY_SAVED,
    });
  });

  it("answers 409 for a concurrent change when every attempt conflicts", async () => {
    const { transaction } = createDataSource({ failures: [conflict(), conflict(), conflict()] });

    await expect(new DocumentRepository().saveDocument(saveRequest())).rejects.toMatchObject({
      statusCode: 409,
      message: CONCURRENT_CHANGE,
    });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("passes any other database error on without retrying", async () => {
    const failure = new Error("connection terminated unexpectedly");
    const { transaction, repositoryOf } = createDataSource();
    repositoryOf(Document).insert.mockRejectedValueOnce(failure);

    await expect(new DocumentRepository().saveDocument(saveRequest())).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});

describe("DocumentRepository.findDocuments", () => {
  const { IsNull } = require("typeorm");
  const SECOND_DOCUMENT_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  const SECOND_VERSION_ID = "4c3b2a1f-0e9d-4c8b-9a7f-6e5d4c3b2a1f";
  const LISTED_DOCUMENTS = Object.freeze([
    { id: DOCUMENT_ID, host_id: HOST, current_version_id: VERSION_ID },
    { id: SECOND_DOCUMENT_ID, host_id: HOST, current_version_id: SECOND_VERSION_ID },
  ]);
  const LISTED_VERSIONS = Object.freeze([{ id: VERSION_ID }, { id: SECOND_VERSION_ID }]);
  const LISTED_LINKS = Object.freeze([{ document_id: DOCUMENT_ID, entity_type: "property", entity_id: "property-1" }]);
  const DOCUMENT_ORDER = { created_at: "DESC", id: "DESC" };
  const LINK_ORDER = { created_at: "ASC", id: "ASC" };

  const createReadSource = ({
    linkedDocuments = [{ document_id: DOCUMENT_ID }],
    documents = LISTED_DOCUMENTS,
    versions = LISTED_VERSIONS,
    links = LISTED_LINKS,
  } = {}) => {
    const isEntityFilter = (options) => Object.hasOwn(options.where, "entity_type");
    const repositories = new Map([
      [Document, { find: jest.fn(async () => documents) }],
      [Document_Version, { find: jest.fn(async () => versions) }],
      [
        Document_Relationship,
        { find: jest.fn(async (options) => (isEntityFilter(options) ? linkedDocuments : links)) },
      ],
    ]);
    const dataSource = { getRepository: jest.fn((entity) => repositories.get(entity)) };
    Database.getInstance.mockResolvedValue(dataSource);
    const findOf = (entity) => repositories.get(entity).find;
    const entityFilterCalls = () =>
      findOf(Document_Relationship).mock.calls.filter(([options]) => isEntityFilter(options));
    const linkCalls = () => findOf(Document_Relationship).mock.calls.filter(([options]) => !isEntityFilter(options));
    return { findOf, entityFilterCalls, linkCalls };
  };

  const listRequest = (overrides = {}) => ({
    hostId: HOST,
    category: null,
    entity: null,
    archived: false,
    ...overrides,
  });

  it("reads only the caller's archived documents that are not deleted when archived is asked", async () => {
    const { Not } = require("typeorm");
    const { findOf } = createReadSource();

    await new DocumentRepository().findDocuments(listRequest({ archived: true, category: "insurance" }));

    expect(findOf(Document)).toHaveBeenCalledWith({
      where: { host_id: HOST, archived_at: Not(IsNull()), deleted_at: IsNull(), category: "insurance" },
      order: DOCUMENT_ORDER,
    });
  });

  it("reads the caller's documents that are neither archived nor deleted, newest first", async () => {
    const { findOf, entityFilterCalls } = createReadSource();

    await new DocumentRepository().findDocuments(listRequest());

    expect(entityFilterCalls()).toEqual([]);
    expect(findOf(Document)).toHaveBeenCalledTimes(1);
    expect(findOf(Document)).toHaveBeenCalledWith({
      where: { host_id: HOST, archived_at: IsNull(), deleted_at: IsNull() },
      order: DOCUMENT_ORDER,
    });
  });

  it("returns the documents with their current versions and links", async () => {
    createReadSource();

    await expect(new DocumentRepository().findDocuments(listRequest())).resolves.toEqual({
      documents: LISTED_DOCUMENTS,
      versions: LISTED_VERSIONS,
      links: LISTED_LINKS,
    });
  });

  it("filters the documents on the category", async () => {
    const { findOf } = createReadSource();

    await new DocumentRepository().findDocuments(listRequest({ category: "insurance" }));

    expect(findOf(Document)).toHaveBeenCalledWith({
      where: { host_id: HOST, archived_at: IsNull(), deleted_at: IsNull(), category: "insurance" },
      order: DOCUMENT_ORDER,
    });
  });

  it("reads the caller's links to the entity first, and only the documents they name, once each", async () => {
    const linkedDocuments = [
      { document_id: DOCUMENT_ID },
      { document_id: SECOND_DOCUMENT_ID },
      { document_id: DOCUMENT_ID },
    ];
    const { findOf, entityFilterCalls } = createReadSource({ linkedDocuments });
    const entity = { entity_type: "owner", entity_id: OWNER_ID };

    await new DocumentRepository().findDocuments(listRequest({ category: "insurance", entity }));

    expect(entityFilterCalls()).toEqual([
      [{ select: { document_id: true }, where: { host_id: HOST, entity_type: "owner", entity_id: OWNER_ID } }],
    ]);
    expect(findOf(Document)).toHaveBeenCalledWith({
      where: {
        host_id: HOST,
        archived_at: IsNull(),
        deleted_at: IsNull(),
        category: "insurance",
        id: In([DOCUMENT_ID, SECOND_DOCUMENT_ID]),
      },
      order: DOCUMENT_ORDER,
    });
  });

  it("answers an empty list without reading documents when nothing of the caller links to the entity", async () => {
    const { findOf, linkCalls } = createReadSource({ linkedDocuments: [] });
    const entity = { entity_type: "property", entity_id: "property-9" };

    await expect(new DocumentRepository().findDocuments(listRequest({ entity }))).resolves.toEqual({
      documents: [],
      versions: [],
      links: [],
    });
    expect(findOf(Document)).not.toHaveBeenCalled();
    expect(findOf(Document_Version)).not.toHaveBeenCalled();
    expect(linkCalls()).toEqual([]);
  });

  it("reads no versions and no links when there are no documents", async () => {
    const { findOf, linkCalls } = createReadSource({ documents: [] });

    await expect(new DocumentRepository().findDocuments(listRequest())).resolves.toEqual({
      documents: [],
      versions: [],
      links: [],
    });
    expect(findOf(Document_Version)).not.toHaveBeenCalled();
    expect(linkCalls()).toEqual([]);
  });

  it("reads only the caller's current versions of the listed documents", async () => {
    const { findOf } = createReadSource();

    await new DocumentRepository().findDocuments(listRequest());

    expect(findOf(Document_Version)).toHaveBeenCalledWith({
      where: { host_id: HOST, id: In([VERSION_ID, SECOND_VERSION_ID]) },
    });
  });

  it("skips documents without a current version, and reads no versions when none has one", async () => {
    const documents = [
      { id: DOCUMENT_ID, current_version_id: null },
      { id: SECOND_DOCUMENT_ID, current_version_id: null },
    ];
    const { findOf } = createReadSource({ documents });

    await expect(new DocumentRepository().findDocuments(listRequest())).resolves.toMatchObject({ versions: [] });
    expect(findOf(Document_Version)).not.toHaveBeenCalled();
  });

  it("reads only the caller's links of the listed documents", async () => {
    const { linkCalls } = createReadSource();

    await new DocumentRepository().findDocuments(listRequest());

    expect(linkCalls()).toEqual([
      [{ where: { host_id: HOST, document_id: In([DOCUMENT_ID, SECOND_DOCUMENT_ID]) }, order: LINK_ORDER }],
    ]);
  });

  it("reads the versions and the links in one query each, however many documents there are", async () => {
    const documents = Array.from({ length: 5 }, (_, index) => ({
      id: `document-${index}`,
      current_version_id: `version-${index}`,
    }));
    const { findOf, linkCalls } = createReadSource({ documents });

    await new DocumentRepository().findDocuments(listRequest());

    expect(findOf(Document)).toHaveBeenCalledTimes(1);
    expect(findOf(Document_Version)).toHaveBeenCalledTimes(1);
    expect(linkCalls()).toHaveLength(1);
  });

  it("reads the versions and the links at the same time", async () => {
    const { findOf, linkCalls } = createReadSource();
    let releaseVersions;
    findOf(Document_Version).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseVersions = () => resolve(LISTED_VERSIONS);
        })
    );

    const listing = new DocumentRepository().findDocuments(listRequest());
    await new Promise((resolve) => setImmediate(resolve));

    expect(linkCalls()).toHaveLength(1);
    releaseVersions();
    await expect(listing).resolves.toMatchObject({ versions: LISTED_VERSIONS });
  });

  it("passes a database error on", async () => {
    const failure = new Error("connection terminated unexpectedly");
    const { findOf } = createReadSource();
    findOf(Document).mockRejectedValueOnce(failure);

    await expect(new DocumentRepository().findDocuments(listRequest())).rejects.toBe(failure);
  });
});

describe("DocumentRepository.findDocumentWithCurrentVersion", () => {
  const { IsNull } = require("typeorm");
  const OPEN_DOCUMENT = Object.freeze({ id: DOCUMENT_ID, host_id: HOST, current_version_id: VERSION_ID });
  const CURRENT_VERSION = Object.freeze({
    id: VERSION_ID,
    document_id: DOCUMENT_ID,
    storage_key: "documents/host-1/a.pdf",
  });

  const createViewSource = ({ document = OPEN_DOCUMENT, version = CURRENT_VERSION } = {}) => {
    const repositories = new Map([
      [Document, { findOne: jest.fn(async () => document) }],
      [Document_Version, { findOne: jest.fn(async () => version) }],
    ]);
    Database.getInstance.mockResolvedValue({ getRepository: jest.fn((entity) => repositories.get(entity)) });
    return { findOneOf: (entity) => repositories.get(entity).findOne };
  };

  const viewRequest = { hostId: HOST, documentId: DOCUMENT_ID };

  it("reads the caller's document that is not deleted, archived or not, then its current version", async () => {
    const { findOneOf } = createViewSource();

    await expect(new DocumentRepository().findDocumentWithCurrentVersion(viewRequest)).resolves.toEqual({
      document: OPEN_DOCUMENT,
      version: CURRENT_VERSION,
    });
    expect(findOneOf(Document)).toHaveBeenCalledWith({
      where: { id: DOCUMENT_ID, host_id: HOST, deleted_at: IsNull() },
    });
    expect(findOneOf(Document_Version)).toHaveBeenCalledWith({
      where: { id: VERSION_ID, document_id: DOCUMENT_ID, host_id: HOST },
    });
  });

  it("reads no version when the caller has no such open document", async () => {
    const { findOneOf } = createViewSource({ document: null });

    await expect(new DocumentRepository().findDocumentWithCurrentVersion(viewRequest)).resolves.toEqual({
      document: null,
      version: null,
    });
    expect(findOneOf(Document_Version)).not.toHaveBeenCalled();
  });

  it("reads no version when the document has no current version", async () => {
    const document = { ...OPEN_DOCUMENT, current_version_id: null };
    const { findOneOf } = createViewSource({ document });

    await expect(new DocumentRepository().findDocumentWithCurrentVersion(viewRequest)).resolves.toEqual({
      document,
      version: null,
    });
    expect(findOneOf(Document_Version)).not.toHaveBeenCalled();
  });

  it("returns no version when the current version row is missing", async () => {
    createViewSource({ version: null });

    await expect(new DocumentRepository().findDocumentWithCurrentVersion(viewRequest)).resolves.toEqual({
      document: OPEN_DOCUMENT,
      version: null,
    });
  });
});

describe("DocumentRepository.changeDocumentState", () => {
  const { IsNull } = require("typeorm");
  const LOCKED_DOCUMENT = Object.freeze({
    id: DOCUMENT_ID,
    host_id: HOST,
    status: "active",
    current_version_id: VERSION_ID,
    updated_at: NOW - 1,
    archived_at: null,
    deleted_at: null,
  });
  const CURRENT_VERSIONS = Object.freeze([{ id: VERSION_ID, document_id: DOCUMENT_ID }]);
  const DOCUMENT_LINKS = Object.freeze([{ document_id: DOCUMENT_ID, entity_type: "owner", entity_id: OWNER_ID }]);
  const CHANGES = Object.freeze({ status: "archived", archived_at: NOW, updated_at: NOW });
  const ARCHIVED_ACTIVITY = Object.freeze({
    document_id: DOCUMENT_ID,
    host_id: HOST,
    actor_id: HOST,
    action: "DOCUMENT_ARCHIVED",
    details: null,
    created_at: NOW,
  });
  const LINK_ORDER = { created_at: "ASC", id: "ASC" };

  const createChangeSource = ({ document = LOCKED_DOCUMENT, failures = [] } = {}) => {
    const calls = [];
    const recorder = (name, answer) =>
      jest.fn(async () => {
        calls.push(name);
        return answer;
      });
    const repositories = new Map([
      [
        Document,
        { findOne: recorder("lock document", document), update: recorder("update document", { affected: 1 }) },
      ],
      [Document_Activity, { insert: recorder("insert activity", { generatedMaps: [{ id: "activity-1" }] }) }],
      [Document_Version, { find: recorder("read versions", CURRENT_VERSIONS) }],
      [Document_Relationship, { find: recorder("read links", DOCUMENT_LINKS) }],
    ]);
    const manager = { getRepository: jest.fn((entity) => repositories.get(entity)) };
    const pendingFailures = [...failures];
    const transaction = jest.fn(async (work) => {
      calls.push("begin");
      const result = await work(manager);
      const failure = pendingFailures.shift();
      if (failure) {
        throw failure;
      }
      calls.push("commit");
      return result;
    });
    Database.getInstance.mockResolvedValue({ transaction });
    return { calls, transaction, repositoryOf: (entity) => repositories.get(entity) };
  };

  const changeRequest = (transition = jest.fn(() => ({ changes: CHANGES, activity: ARCHIVED_ACTIVITY }))) => ({
    hostId: HOST,
    documentId: DOCUMENT_ID,
    transition,
  });

  it("locks the caller's document that is not deleted, by id and host", async () => {
    const { repositoryOf } = createChangeSource();

    await new DocumentRepository().changeDocumentState(changeRequest());

    expect(repositoryOf(Document).findOne).toHaveBeenCalledWith({
      where: { id: DOCUMENT_ID, host_id: HOST, deleted_at: IsNull() },
      lock: { mode: "pessimistic_write" },
    });
  });

  it("hands the locked document to the transition", async () => {
    createChangeSource();
    const transition = jest.fn(() => null);

    await new DocumentRepository().changeDocumentState(changeRequest(transition));

    expect(transition).toHaveBeenCalledWith(LOCKED_DOCUMENT);
  });

  it("writes the change and its activity in one transaction, then reads the version and links", async () => {
    const { calls, transaction, repositoryOf } = createChangeSource();

    await new DocumentRepository().changeDocumentState(changeRequest());

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      "begin",
      "lock document",
      "update document",
      "insert activity",
      "read versions",
      "read links",
      "commit",
    ]);
    expect(repositoryOf(Document).update).toHaveBeenCalledWith({ id: DOCUMENT_ID, host_id: HOST }, CHANGES);
    expect(repositoryOf(Document_Activity).insert).toHaveBeenCalledWith([ARCHIVED_ACTIVITY]);
  });

  it("returns the changed document with its current version and links, read for the caller's host", async () => {
    const { repositoryOf } = createChangeSource();

    await expect(new DocumentRepository().changeDocumentState(changeRequest())).resolves.toEqual({
      documents: [{ ...LOCKED_DOCUMENT, ...CHANGES }],
      versions: CURRENT_VERSIONS,
      links: DOCUMENT_LINKS,
    });
    expect(repositoryOf(Document_Version).find).toHaveBeenCalledWith({
      where: { host_id: HOST, id: In([VERSION_ID]) },
    });
    expect(repositoryOf(Document_Relationship).find).toHaveBeenCalledWith({
      where: { host_id: HOST, document_id: In([DOCUMENT_ID]) },
      order: LINK_ORDER,
    });
  });

  it("writes nothing when the transition has nothing to change, and returns the document as it is", async () => {
    const { calls, repositoryOf } = createChangeSource();

    await expect(new DocumentRepository().changeDocumentState(changeRequest(jest.fn(() => null)))).resolves.toEqual({
      documents: [LOCKED_DOCUMENT],
      versions: CURRENT_VERSIONS,
      links: DOCUMENT_LINKS,
    });
    expect(repositoryOf(Document).update).not.toHaveBeenCalled();
    expect(repositoryOf(Document_Activity).insert).not.toHaveBeenCalled();
    expect(calls).toEqual(["begin", "lock document", "read versions", "read links", "commit"]);
  });

  it("returns null and writes nothing when the caller has no such document that is not deleted", async () => {
    const { calls, repositoryOf } = createChangeSource({ document: null });
    const transition = jest.fn();

    await expect(new DocumentRepository().changeDocumentState(changeRequest(transition))).resolves.toBeNull();
    expect(transition).not.toHaveBeenCalled();
    expect(repositoryOf(Document).update).not.toHaveBeenCalled();
    expect(repositoryOf(Document_Activity).insert).not.toHaveBeenCalled();
    expect(calls).toEqual(["begin", "lock document", "commit"]);
  });

  it("reads no versions for a document without a current version", async () => {
    const { repositoryOf } = createChangeSource({ document: { ...LOCKED_DOCUMENT, current_version_id: null } });

    const { versions } = await new DocumentRepository().changeDocumentState(changeRequest());

    expect(versions).toEqual([]);
    expect(repositoryOf(Document_Version).find).not.toHaveBeenCalled();
  });

  it("runs the transaction again after a DSQL conflict and returns the changed document", async () => {
    const { transaction } = createChangeSource({ failures: [conflict()] });

    await expect(new DocumentRepository().changeDocumentState(changeRequest())).resolves.toMatchObject({
      documents: [{ id: DOCUMENT_ID, status: "archived" }],
    });
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("answers 409 for a concurrent change when every attempt conflicts", async () => {
    const { transaction } = createChangeSource({ failures: [conflict(), conflict(), conflict()] });

    const outcome = new DocumentRepository().changeDocumentState(changeRequest());

    await expect(outcome).rejects.toBeInstanceOf(ConflictException);
    await expect(outcome).rejects.toMatchObject({ statusCode: 409, message: CONCURRENT_CHANGE });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it("passes any other database error on without retrying", async () => {
    const failure = new Error("connection terminated unexpectedly");
    const { transaction, repositoryOf } = createChangeSource();
    repositoryOf(Document).update.mockRejectedValueOnce(failure);

    await expect(new DocumentRepository().changeDocumentState(changeRequest())).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("passes an error of the activity insert on without retrying or committing", async () => {
    const failure = new Error("value too long for type character varying(50)");
    const { calls, transaction, repositoryOf } = createChangeSource();
    repositoryOf(Document_Activity).insert.mockRejectedValueOnce(failure);

    await expect(new DocumentRepository().changeDocumentState(changeRequest())).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["begin", "lock document", "update document"]);
  });
});
