import { DocumentService } from "../../functions/documents/business/service/documentService.js";
import { BadRequestException } from "../../functions/documents/util/exception/badRequestException.js";

const HOST = "host-1";
const DOCUMENT_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
const VERSION_ID = "3f2b6c1e-8a4d-4b7e-9c2f-1a2b3c4d5e6f";
const OWNER_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const KEY = `documents/${HOST}/${VERSION_ID}.pdf`;
const NOW = 1790000000000;
const STORED_PDF = Object.freeze({ contentType: "application/pdf", contentLength: 4096 });
const SAVED = Object.freeze({ document: { id: DOCUMENT_ID }, version: { id: VERSION_ID }, links: [] });
const LINK_NOT_FOUND = "A linked property or owner was not found.";

const bodyWith = (fields = {}) => ({
  key: KEY,
  file_name: "Lease 2026.pdf",
  category: "agreements_contracts",
  expiration_date: 1800000000000,
  ...fields,
});

const serviceFor = ({ storedFile = STORED_PDF } = {}) => {
  const storageRepository = { findUploadedFile: jest.fn().mockResolvedValue(storedFile) };
  const documentRepository = { saveDocument: jest.fn().mockResolvedValue(SAVED) };
  const clock = jest.fn(() => NOW);
  const service = new DocumentService({ storageRepository, documentRepository, clock, newId: () => DOCUMENT_ID });
  return { service, storageRepository, documentRepository, clock };
};

const savedRequestOf = (documentRepository) => documentRepository.saveDocument.mock.calls[0][0];

describe("DocumentService.createDocument", () => {
  it("saves the document, its first version, its links and the activity, with one clock value", async () => {
    const { service, documentRepository, clock } = serviceFor();
    const body = bodyWith({
      title: "Lease",
      description: "Signed.",
      issue_date: 1780000000000,
      expiration_date: 1800000000000,
      links: [
        { entity_type: "property", entity_id: "property-1" },
        { entity_type: "owner", entity_id: OWNER_ID },
      ],
    });

    await service.createDocument(HOST, body);

    expect(clock).toHaveBeenCalledTimes(1);
    expect(savedRequestOf(documentRepository)).toEqual({
      hostId: HOST,
      document: {
        id: DOCUMENT_ID,
        host_id: HOST,
        title: "Lease",
        description: "Signed.",
        category: "agreements_contracts",
        review_status: null,
        current_version_id: VERSION_ID,
        issue_date: 1780000000000,
        expiration_date: 1800000000000,
        created_by: HOST,
        created_at: NOW,
        updated_at: NOW,
        archived_at: null,
        deleted_at: null,
      },
      version: {
        id: VERSION_ID,
        document_id: DOCUMENT_ID,
        host_id: HOST,
        version_number: 1,
        storage_key: KEY,
        file_name: "Lease 2026.pdf",
        mime_type: "application/pdf",
        file_size: 4096,
        checksum: null,
        uploaded_by: HOST,
        change_description: null,
        created_at: NOW,
      },
      relationships: [
        {
          document_id: DOCUMENT_ID,
          host_id: HOST,
          entity_type: "property",
          entity_id: "property-1",
          created_by: HOST,
          created_at: NOW,
        },
        {
          document_id: DOCUMENT_ID,
          host_id: HOST,
          entity_type: "owner",
          entity_id: OWNER_ID,
          created_by: HOST,
          created_at: NOW,
        },
      ],
      activity: {
        document_id: DOCUMENT_ID,
        host_id: HOST,
        actor_id: HOST,
        action: "DOCUMENT_CREATED",
        details: null,
        created_at: NOW,
      },
      propertyIds: ["property-1"],
      ownerIds: [OWNER_ID],
      assertLinksFound: expect.any(Function),
    });
  });

  it("returns what the repository saved", async () => {
    const { service } = serviceFor();

    await expect(service.createDocument(HOST, bodyWith())).resolves.toBe(SAVED);
  });

  it("names the document after its file when no title is given", async () => {
    const { service, documentRepository } = serviceFor();

    await service.createDocument(HOST, bodyWith({ file_name: "  Deed.pdf " }));

    expect(savedRequestOf(documentRepository).document.title).toBe("Deed.pdf");
  });

  it("takes the type and size from storage", async () => {
    const { service, documentRepository } = serviceFor({
      storedFile: { contentType: "application/pdf", contentLength: 777 },
    });

    await service.createDocument(HOST, bodyWith());

    expect(savedRequestOf(documentRepository).version).toMatchObject({ mime_type: "application/pdf", file_size: 777 });
  });

  it("confirms the upload before it saves", async () => {
    const { service, storageRepository, documentRepository } = serviceFor();

    await service.createDocument(HOST, bodyWith());

    expect(storageRepository.findUploadedFile).toHaveBeenCalledWith(KEY);
    const confirmedAt = storageRepository.findUploadedFile.mock.invocationCallOrder[0];
    expect(confirmedAt).toBeLessThan(documentRepository.saveDocument.mock.invocationCallOrder[0]);
  });

  it("refuses the key of another host without reading storage or saving", async () => {
    const { service, storageRepository, documentRepository } = serviceFor();

    await expect(service.createDocument("host-2", bodyWith())).rejects.toMatchObject({ statusCode: 400 });
    expect(storageRepository.findUploadedFile).not.toHaveBeenCalled();
    expect(documentRepository.saveDocument).not.toHaveBeenCalled();
  });

  test.each([
    ["a missing file", null, "The file was not found. Upload it again."],
    [
      "an empty file",
      { contentType: "application/pdf", contentLength: 0 },
      "An empty file cannot be uploaded. Choose a file that has content.",
    ],
    [
      "a file over 5 MB",
      { contentType: "application/pdf", contentLength: 5242881 },
      "A document can be at most 5 MB. Choose a smaller file.",
    ],
    [
      "another type than the key",
      { contentType: "image/png", contentLength: 4096 },
      "The file in storage does not have the type of its name. Upload it again.",
    ],
  ])("answers 400 for %s and saves nothing", async (_label, storedFile, message) => {
    const { service, documentRepository } = serviceFor({ storedFile });

    const outcome = service.createDocument(HOST, bodyWith());

    await expect(outcome).rejects.toBeInstanceOf(BadRequestException);
    await expect(outcome).rejects.toMatchObject({ statusCode: 400, message });
    expect(documentRepository.saveDocument).not.toHaveBeenCalled();
  });

  describe("the link check it hands to the repository", () => {
    const linkCheckFor = async (links) => {
      const { service, documentRepository } = serviceFor();
      await service.createDocument(HOST, bodyWith({ links }));
      return savedRequestOf(documentRepository).assertLinksFound;
    };
    const links = [
      { entity_type: "property", entity_id: "property-1" },
      { entity_type: "property", entity_id: "property-2" },
      { entity_type: "owner", entity_id: OWNER_ID },
    ];

    it("passes when every linked property and owner was found", async () => {
      const assertLinksFound = await linkCheckFor(links);

      expect(() =>
        assertLinksFound({ properties: [{ id: "property-1" }, { id: "property-2" }], owners: [{ id: OWNER_ID }] })
      ).not.toThrow();
    });

    test.each([
      ["a property", { properties: [{ id: "property-1" }], owners: [{ id: OWNER_ID }] }],
      ["an owner", { properties: [{ id: "property-1" }, { id: "property-2" }], owners: [] }],
    ])("answers 400 when %s was not found", async (_label, found) => {
      const assertLinksFound = await linkCheckFor(links);

      expect(() => assertLinksFound(found)).toThrow(new BadRequestException(LINK_NOT_FOUND));
    });

    it("passes when there are no links", async () => {
      const assertLinksFound = await linkCheckFor(undefined);

      expect(() => assertLinksFound({ properties: [], owners: [] })).not.toThrow();
    });
  });
});

describe("DocumentService.listDocuments", () => {
  const SECOND_DOCUMENT_ID = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
  const DOCUMENT_ROW = Object.freeze({
    id: DOCUMENT_ID,
    host_id: HOST,
    title: "Lease",
    description: "Signed.",
    category: "agreements_contracts",
    status: "active",
    visibility: "internal",
    review_status: null,
    current_version_id: VERSION_ID,
    issue_date: 1780000000000,
    expiration_date: 1800000000000,
    created_by: HOST,
    created_at: NOW,
    updated_at: NOW,
    archived_at: null,
    deleted_at: null,
  });
  const VERSION_ROW = Object.freeze({
    id: VERSION_ID,
    document_id: DOCUMENT_ID,
    host_id: HOST,
    version_number: 1,
    storage_key: KEY,
    file_name: "Lease 2026.pdf",
    mime_type: "application/pdf",
    file_size: 4096,
    checksum: null,
    uploaded_by: HOST,
    change_description: null,
    created_at: NOW,
  });
  const linkRow = (documentId, entityType, entityId) => ({
    id: `link-${entityId}`,
    document_id: documentId,
    host_id: HOST,
    entity_type: entityType,
    entity_id: entityId,
    created_by: HOST,
    created_at: NOW,
  });

  const listingServiceFor = (found) => {
    const documentRepository = { findDocuments: jest.fn().mockResolvedValue(found) };
    const service = new DocumentService({
      storageRepository: {},
      documentRepository,
      clock: jest.fn(),
      newId: jest.fn(),
    });
    return { service, documentRepository };
  };

  it("lists each document with its current version and links, without the host or the storage key", async () => {
    const { service } = listingServiceFor({
      documents: [DOCUMENT_ROW],
      versions: [VERSION_ROW],
      links: [linkRow(DOCUMENT_ID, "property", "property-1"), linkRow(DOCUMENT_ID, "owner", OWNER_ID)],
    });

    await expect(service.listDocuments(HOST, { action: "list" })).resolves.toEqual({
      documents: [
        {
          id: DOCUMENT_ID,
          title: "Lease",
          description: "Signed.",
          category: "agreements_contracts",
          status: "active",
          visibility: "internal",
          review_status: null,
          issue_date: 1780000000000,
          expiration_date: 1800000000000,
          created_by: HOST,
          created_at: NOW,
          updated_at: NOW,
          archived_at: null,
          current_version: {
            id: VERSION_ID,
            version_number: 1,
            file_name: "Lease 2026.pdf",
            mime_type: "application/pdf",
            file_size: 4096,
            uploaded_by: HOST,
            created_at: NOW,
          },
          links: [
            { entity_type: "property", entity_id: "property-1" },
            { entity_type: "owner", entity_id: OWNER_ID },
          ],
        },
      ],
    });
  });

  it("keeps the order of the repository and gives each document only its own links", async () => {
    const second = { ...DOCUMENT_ROW, id: SECOND_DOCUMENT_ID, current_version_id: null };
    const { service } = listingServiceFor({
      documents: [second, DOCUMENT_ROW],
      versions: [VERSION_ROW],
      links: [linkRow(DOCUMENT_ID, "property", "property-1"), linkRow(SECOND_DOCUMENT_ID, "property", "property-2")],
    });

    const { documents } = await service.listDocuments(HOST, { action: "list" });

    expect(documents.map((document) => [document.id, document.links])).toEqual([
      [SECOND_DOCUMENT_ID, [{ entity_type: "property", entity_id: "property-2" }]],
      [DOCUMENT_ID, [{ entity_type: "property", entity_id: "property-1" }]],
    ]);
  });

  it("gives null as current version when there is none, or when it was not found", async () => {
    const withoutVersion = { ...DOCUMENT_ROW, id: SECOND_DOCUMENT_ID, current_version_id: null };
    const { service } = listingServiceFor({ documents: [DOCUMENT_ROW, withoutVersion], versions: [], links: [] });

    const { documents } = await service.listDocuments(HOST, { action: "list" });

    expect(documents.map((document) => document.current_version)).toEqual([null, null]);
    expect(documents.map((document) => document.links)).toEqual([[], []]);
  });

  it("answers an empty list", async () => {
    const { service } = listingServiceFor({ documents: [], versions: [], links: [] });

    await expect(service.listDocuments(HOST, { action: "list" })).resolves.toEqual({ documents: [] });
  });

  it("hands the caller's host and the validated filters to the repository", async () => {
    const { service, documentRepository } = listingServiceFor({ documents: [], versions: [], links: [] });
    const query = { action: "list", category: "insurance", entity_type: "owner", entity_id: OWNER_ID };

    await service.listDocuments(HOST, query);

    expect(documentRepository.findDocuments).toHaveBeenCalledWith({
      hostId: HOST,
      category: "insurance",
      entity: { entity_type: "owner", entity_id: OWNER_ID },
      archived: false,
    });
  });

  it("hands no filters to the repository for the bare list", async () => {
    const { service, documentRepository } = listingServiceFor({ documents: [], versions: [], links: [] });

    await service.listDocuments(HOST, { action: "list" });

    expect(documentRepository.findDocuments).toHaveBeenCalledWith({
      hostId: HOST,
      category: null,
      entity: null,
      archived: false,
    });
  });

  it("asks the repository for the archived documents when archived is true", async () => {
    const { service, documentRepository } = listingServiceFor({ documents: [], versions: [], links: [] });

    await service.listDocuments(HOST, { action: "list", archived: "true" });

    expect(documentRepository.findDocuments).toHaveBeenCalledWith({
      hostId: HOST,
      category: null,
      entity: null,
      archived: true,
    });
  });

  it("lists when an archived document was archived", async () => {
    const archivedAt = NOW + 1000;
    const { service } = listingServiceFor({
      documents: [{ ...DOCUMENT_ROW, status: "archived", archived_at: archivedAt }],
      versions: [VERSION_ROW],
      links: [],
    });

    const { documents } = await service.listDocuments(HOST, { action: "list", archived: "true" });

    expect(documents.map((document) => [document.status, document.archived_at])).toEqual([["archived", archivedAt]]);
  });

  it("refuses an archived value other than true before reading anything", async () => {
    const { service, documentRepository } = listingServiceFor({ documents: [], versions: [], links: [] });

    await expect(service.listDocuments(HOST, { action: "list", archived: "false" })).rejects.toMatchObject({
      statusCode: 400,
      message: "archived must be true.",
    });
    expect(documentRepository.findDocuments).not.toHaveBeenCalled();
  });

  it("refuses an invalid query before reading anything", async () => {
    const { service, documentRepository } = listingServiceFor({ documents: [], versions: [], links: [] });

    await expect(service.listDocuments(HOST, { action: "list", hostId: "host-2" })).rejects.toBeInstanceOf(
      BadRequestException
    );
    expect(documentRepository.findDocuments).not.toHaveBeenCalled();
  });
});

describe("DocumentService.getViewUrl", () => {
  const VIEW_URL = "https://signed.example/view";
  const OPEN_DOCUMENT = Object.freeze({ id: DOCUMENT_ID, host_id: HOST, current_version_id: VERSION_ID });
  const CURRENT_VERSION = Object.freeze({ id: VERSION_ID, storage_key: KEY, file_name: "Lease 2026.pdf" });

  const viewServiceFor = ({ found = { document: OPEN_DOCUMENT, version: CURRENT_VERSION } } = {}) => {
    const storageRepository = { createViewUrl: jest.fn().mockResolvedValue(VIEW_URL) };
    const documentRepository = { findDocumentWithCurrentVersion: jest.fn().mockResolvedValue(found) };
    const service = new DocumentService({ storageRepository, documentRepository });
    return { service, storageRepository, documentRepository };
  };

  const viewQuery = (fields = {}) => ({ action: "view-url", id: DOCUMENT_ID, ...fields });

  it("signs the stored key of the current version, named after its file, inline by default", async () => {
    const { service, storageRepository, documentRepository } = viewServiceFor();

    await expect(service.getViewUrl(HOST, viewQuery())).resolves.toEqual({ url: VIEW_URL });
    expect(documentRepository.findDocumentWithCurrentVersion).toHaveBeenCalledWith({
      hostId: HOST,
      documentId: DOCUMENT_ID,
    });
    expect(storageRepository.createViewUrl).toHaveBeenCalledWith(KEY, "Lease 2026.pdf", "inline");
  });

  test.each(["inline", "attachment"])("signs with the %s disposition that was asked", async (disposition) => {
    const { service, storageRepository } = viewServiceFor();

    await service.getViewUrl(HOST, viewQuery({ disposition }));

    expect(storageRepository.createViewUrl).toHaveBeenCalledWith(KEY, "Lease 2026.pdf", disposition);
  });

  it("signs the file of an archived document", async () => {
    const archived = { ...OPEN_DOCUMENT, status: "archived", archived_at: NOW };
    const { service, storageRepository } = viewServiceFor({ found: { document: archived, version: CURRENT_VERSION } });

    await expect(service.getViewUrl(HOST, viewQuery())).resolves.toEqual({ url: VIEW_URL });
    expect(storageRepository.createViewUrl).toHaveBeenCalledWith(KEY, "Lease 2026.pdf", "inline");
  });

  it("answers 404 and signs nothing when the caller has no such open document", async () => {
    const { service, storageRepository } = viewServiceFor({ found: { document: null, version: null } });

    await expect(service.getViewUrl(HOST, viewQuery())).rejects.toMatchObject({
      statusCode: 404,
      message: "The document was not found.",
    });
    expect(storageRepository.createViewUrl).not.toHaveBeenCalled();
  });

  it("answers 404 and signs nothing when the document has no current version", async () => {
    const { service, storageRepository } = viewServiceFor({ found: { document: OPEN_DOCUMENT, version: null } });

    await expect(service.getViewUrl(HOST, viewQuery())).rejects.toMatchObject({
      statusCode: 404,
      message: "This document has no file to open.",
    });
    expect(storageRepository.createViewUrl).not.toHaveBeenCalled();
  });

  it("refuses a bad query before reading anything", async () => {
    const { service, documentRepository, storageRepository } = viewServiceFor();

    await expect(service.getViewUrl(HOST, viewQuery({ id: "DOCUMENT" }))).rejects.toBeInstanceOf(BadRequestException);
    expect(documentRepository.findDocumentWithCurrentVersion).not.toHaveBeenCalled();
    expect(storageRepository.createViewUrl).not.toHaveBeenCalled();
  });
});

describe("DocumentService state changes", () => {
  const EARLIER = NOW - 86400000;
  const ACTIVE_ROW = Object.freeze({
    id: DOCUMENT_ID,
    host_id: HOST,
    title: "Lease",
    description: null,
    category: "agreements_contracts",
    status: "active",
    visibility: "internal",
    review_status: null,
    current_version_id: VERSION_ID,
    issue_date: null,
    expiration_date: 1800000000000,
    created_by: HOST,
    created_at: EARLIER,
    updated_at: EARLIER,
    archived_at: null,
    deleted_at: null,
  });
  const ARCHIVED_ROW = Object.freeze({ ...ACTIVE_ROW, status: "archived", archived_at: EARLIER });
  const VERSION_ROW = Object.freeze({
    id: VERSION_ID,
    document_id: DOCUMENT_ID,
    host_id: HOST,
    version_number: 1,
    storage_key: KEY,
    file_name: "Lease 2026.pdf",
    mime_type: "application/pdf",
    file_size: 4096,
    uploaded_by: HOST,
    created_at: EARLIER,
  });
  const LINK_ROW = Object.freeze({
    document_id: DOCUMENT_ID,
    host_id: HOST,
    entity_type: "owner",
    entity_id: OWNER_ID,
  });

  const activityOf = (action) => ({
    document_id: DOCUMENT_ID,
    host_id: HOST,
    actor_id: HOST,
    action,
    details: null,
    created_at: NOW,
  });

  const changingServiceFor = ({
    changed = { documents: [ACTIVE_ROW], versions: [VERSION_ROW], links: [LINK_ROW] },
  } = {}) => {
    const documentRepository = { changeDocumentState: jest.fn().mockResolvedValue(changed) };
    const clock = jest.fn(() => NOW);
    const service = new DocumentService({ storageRepository: {}, documentRepository, clock, newId: jest.fn() });
    return { service, documentRepository, clock };
  };

  const transitionHandedOver = (documentRepository) =>
    documentRepository.changeDocumentState.mock.calls[0][0].transition;

  const CHANGES = [
    ["archive", "archiveDocument"],
    ["unarchive", "unarchiveDocument"],
    ["delete", "deleteDocument"],
  ];

  describe.each(CHANGES)("%s", (action, method) => {
    it("hands the caller's host, the document id and a transition to the repository", async () => {
      const { service, documentRepository } = changingServiceFor();

      await service[method](HOST, { action, id: DOCUMENT_ID });

      expect(documentRepository.changeDocumentState).toHaveBeenCalledTimes(1);
      expect(documentRepository.changeDocumentState).toHaveBeenCalledWith({
        hostId: HOST,
        documentId: DOCUMENT_ID,
        transition: expect.any(Function),
      });
    });

    it("reads the clock once per request", async () => {
      const { service, documentRepository, clock } = changingServiceFor();

      await service[method](HOST, { action, id: DOCUMENT_ID });
      const transition = transitionHandedOver(documentRepository);
      transition(ACTIVE_ROW);
      transition(ARCHIVED_ROW);

      expect(clock).toHaveBeenCalledTimes(1);
    });

    it("answers the document in the list shape, with its current version and links", async () => {
      const { service } = changingServiceFor();

      const { document } = await service[method](HOST, { action, id: DOCUMENT_ID });

      expect(document).toMatchObject({ id: DOCUMENT_ID, status: "active", archived_at: null });
      expect(document.current_version).toMatchObject({ id: VERSION_ID, file_name: "Lease 2026.pdf" });
      expect(document.links).toEqual([{ entity_type: "owner", entity_id: OWNER_ID }]);
      expect(document).not.toHaveProperty("host_id");
      expect(document).not.toHaveProperty("deleted_at");
      expect(document.current_version).not.toHaveProperty("storage_key");
    });

    it("answers 404 when the caller has no such document that is not deleted", async () => {
      const { service } = changingServiceFor({ changed: null });

      await expect(service[method](HOST, { action, id: DOCUMENT_ID })).rejects.toMatchObject({
        statusCode: 404,
        message: "The document was not found.",
      });
    });

    it("refuses a bad query before reading the clock or the database", async () => {
      const { service, documentRepository, clock } = changingServiceFor();

      await expect(service[method](HOST, { action, id: "DOCUMENT" })).rejects.toBeInstanceOf(BadRequestException);
      expect(documentRepository.changeDocumentState).not.toHaveBeenCalled();
      expect(clock).not.toHaveBeenCalled();
    });

    it("refuses the query of another action", async () => {
      const { service, documentRepository } = changingServiceFor();

      await expect(service[method](HOST, { action: "list", id: DOCUMENT_ID })).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(documentRepository.changeDocumentState).not.toHaveBeenCalled();
    });
  });

  const transitionOf = async (method, action) => {
    const { service, documentRepository } = changingServiceFor();
    await service[method](HOST, { action, id: DOCUMENT_ID });
    return transitionHandedOver(documentRepository);
  };

  it("archives an active document, with one DOCUMENT_ARCHIVED activity", async () => {
    const transition = await transitionOf("archiveDocument", "archive");

    expect(transition(ACTIVE_ROW)).toEqual({
      changes: { status: "archived", archived_at: NOW, updated_at: NOW },
      activity: activityOf("DOCUMENT_ARCHIVED"),
    });
  });

  it("writes nothing to archive a document that is already archived", async () => {
    const transition = await transitionOf("archiveDocument", "archive");

    expect(transition(ARCHIVED_ROW)).toBeNull();
  });

  it("unarchives an archived document, with one DOCUMENT_UNARCHIVED activity", async () => {
    const transition = await transitionOf("unarchiveDocument", "unarchive");

    expect(transition(ARCHIVED_ROW)).toEqual({
      changes: { status: "active", archived_at: null, updated_at: NOW },
      activity: activityOf("DOCUMENT_UNARCHIVED"),
    });
  });

  it("writes nothing to unarchive a document that is not archived", async () => {
    const transition = await transitionOf("unarchiveDocument", "unarchive");

    expect(transition(ACTIVE_ROW)).toBeNull();
  });

  it.each([
    ["an active", ACTIVE_ROW],
    ["an archived", ARCHIVED_ROW],
  ])("deletes %s document, keeps archived_at, with one DOCUMENT_DELETED activity", async (_label, row) => {
    const transition = await transitionOf("deleteDocument", "delete");

    expect(transition(row)).toEqual({
      changes: { status: "deleted", deleted_at: NOW, updated_at: NOW },
      activity: activityOf("DOCUMENT_DELETED"),
    });
  });

  it("answers an archived document as the repository returns it after the change", async () => {
    const { service } = changingServiceFor({
      changed: { documents: [{ ...ARCHIVED_ROW, archived_at: NOW, updated_at: NOW }], versions: [], links: [] },
    });

    const { document } = await service.archiveDocument(HOST, { action: "archive", id: DOCUMENT_ID });

    expect(document).toMatchObject({ status: "archived", archived_at: NOW, updated_at: NOW, current_version: null });
  });
});
