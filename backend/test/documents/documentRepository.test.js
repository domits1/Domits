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
