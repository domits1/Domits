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
