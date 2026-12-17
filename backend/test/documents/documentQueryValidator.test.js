import {
  validateDocumentChangeQuery,
  validateListDocumentsQuery,
  validateViewUrlQuery,
} from "../../functions/documents/business/validation/documentQueryValidator.js";
import { DOCUMENT_CATEGORIES } from "../../functions/documents/util/constant/documentConstants.js";
import { BadRequestException } from "../../functions/documents/util/exception/badRequestException.js";

const OWNER_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const LINK_MESSAGE = "Each link needs an entity_type of property or owner and an entity_id of 1 to 255 characters.";
const CATEGORY_MESSAGE = `category must be one of: ${DOCUMENT_CATEGORIES.join(", ")}.`;
const ENTITY_PAIR_MESSAGE = "entity_type and entity_id must be given together.";

const listQuery = (fields = {}) => ({ action: "list", ...fields });

const refusalOf = (query) => {
  try {
    validateListDocumentsQuery(query);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.statusCode).toBe(400);
    return error.message;
  }
  throw new Error(`Expected ${JSON.stringify(query)} to be refused`);
};

describe("validateListDocumentsQuery", () => {
  it("returns no filters for the bare list action", () => {
    expect(validateListDocumentsQuery(listQuery())).toEqual({ category: null, entity: null, archived: false });
  });

  it.each(DOCUMENT_CATEGORIES)("accepts the category %s", (category) => {
    expect(validateListDocumentsQuery(listQuery({ category }))).toEqual({ category, entity: null, archived: false });
  });

  it("asks for the archived documents only when archived is true", () => {
    expect(validateListDocumentsQuery(listQuery({ archived: "true" }))).toEqual({
      category: null,
      entity: null,
      archived: true,
    });
  });

  it("combines archived with the category and the entity filters", () => {
    const query = listQuery({ archived: "true", category: "insurance", entity_type: "owner", entity_id: OWNER_ID });

    expect(validateListDocumentsQuery(query)).toEqual({
      category: "insurance",
      entity: { entity_type: "owner", entity_id: OWNER_ID },
      archived: true,
    });
  });

  it.each(["false", "TRUE", "True", "1", "yes", "", " true"])("refuses archived=%p", (archived) => {
    expect(refusalOf(listQuery({ archived }))).toBe("archived must be true.");
  });

  it.each(["", "Insurance", "contracts", " insurance"])(
    "refuses the category %p with the create message",
    (category) => {
      expect(refusalOf(listQuery({ category }))).toBe(CATEGORY_MESSAGE);
    }
  );

  it("returns a property filter", () => {
    expect(validateListDocumentsQuery(listQuery({ entity_type: "property", entity_id: "property-1" }))).toEqual({
      category: null,
      entity: { entity_type: "property", entity_id: "property-1" },
      archived: false,
    });
  });

  it("returns an owner filter together with a category", () => {
    const query = listQuery({ category: "insurance", entity_type: "owner", entity_id: OWNER_ID });

    expect(validateListDocumentsQuery(query)).toEqual({
      category: "insurance",
      entity: { entity_type: "owner", entity_id: OWNER_ID },
      archived: false,
    });
  });

  it.each([[{ entity_type: "property" }], [{ entity_id: "property-1" }], [{ entity_type: "owner", entity_id: null }]])(
    "refuses %p because entity_type and entity_id belong together",
    (fields) => {
      expect(refusalOf(listQuery(fields))).toBe(ENTITY_PAIR_MESSAGE);
    }
  );

  it.each([
    [{ entity_type: "booking", entity_id: "booking-1" }],
    [{ entity_type: "Property", entity_id: "property-1" }],
    [{ entity_type: "property", entity_id: "" }],
    [{ entity_type: "property", entity_id: "p".repeat(256) }],
  ])("refuses the link %p with the create message", (fields) => {
    expect(refusalOf(listQuery(fields))).toBe(LINK_MESSAGE);
  });

  it("refuses an owner id that is not a lower-case uuid, as create does", () => {
    expect(refusalOf(listQuery({ entity_type: "owner", entity_id: OWNER_ID.toUpperCase() }))).toBe(
      "An owner link needs the id of the owner, in lower case."
    );
  });

  it.each([["hostId"], ["host_id"], ["limit"], ["status"]])("refuses the unknown parameter %s", (field) => {
    expect(refusalOf(listQuery({ [field]: "x" }))).toBe(`Unknown query parameters: ${field}.`);
  });

  it("names every unknown parameter", () => {
    expect(refusalOf(listQuery({ hostId: "other", offset: "10" }))).toBe("Unknown query parameters: hostId, offset.");
  });

  it.each([["create"], ["LIST"], [undefined]])("refuses the action %p", (action) => {
    expect(refusalOf({ action })).toBe("action must be list.");
  });

  it.each([[null], ["action=list"], [["list"]]])("refuses %p as query parameters", (query) => {
    expect(refusalOf(query)).toBe("Document list query parameters are invalid.");
  });
});

describe("validateViewUrlQuery", () => {
  const DOCUMENT_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
  const ID_MESSAGE = "id must be the id of a document, in lower case.";
  const DISPOSITION_MESSAGE = "disposition must be inline or attachment.";

  const viewQuery = (fields = {}) => ({ action: "view-url", id: DOCUMENT_ID, ...fields });

  const viewRefusalOf = (query) => {
    try {
      validateViewUrlQuery(query);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.statusCode).toBe(400);
      return error.message;
    }
    throw new Error(`Expected ${JSON.stringify(query)} to be refused`);
  };

  it("returns the document id and opens the file inline by default", () => {
    expect(validateViewUrlQuery(viewQuery())).toEqual({ documentId: DOCUMENT_ID, disposition: "inline" });
  });

  it.each(["inline", "attachment"])("accepts the disposition %s", (disposition) => {
    expect(validateViewUrlQuery(viewQuery({ disposition }))).toEqual({ documentId: DOCUMENT_ID, disposition });
  });

  it.each(["", "Inline", "ATTACHMENT", "download", " inline"])("refuses the disposition %p", (disposition) => {
    expect(viewRefusalOf(viewQuery({ disposition }))).toBe(DISPOSITION_MESSAGE);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["in upper case", DOCUMENT_ID.toUpperCase()],
    ["not a UUID", "document-1"],
    ["a UUID with spaces", ` ${DOCUMENT_ID}`],
  ])("refuses an id that is %s", (_label, id) => {
    expect(viewRefusalOf(viewQuery({ id }))).toBe(ID_MESSAGE);
  });

  it("refuses unknown parameters, naming them", () => {
    expect(viewRefusalOf(viewQuery({ hostId: "other-host", key: "documents/other-host/a.pdf" }))).toBe(
      "Unknown query parameters: hostId, key."
    );
  });

  it.each([null, [], "view-url"])("refuses the query %p", (query) => {
    expect(viewRefusalOf(query)).toBe("Document view query parameters are invalid.");
  });

  it("refuses another action", () => {
    expect(viewRefusalOf(viewQuery({ action: "list" }))).toBe("action must be view-url.");
  });
});

describe.each(["archive", "unarchive", "delete"])("validateDocumentChangeQuery for %s", (action) => {
  const DOCUMENT_ID = "0f1e2d3c-4b5a-4968-8776-655443322110";
  const ID_MESSAGE = "id must be the id of a document, in lower case.";

  const changeQuery = (fields = {}) => ({ action, id: DOCUMENT_ID, ...fields });

  const changeRefusalOf = (query) => {
    try {
      validateDocumentChangeQuery(action, query);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.statusCode).toBe(400);
      return error.message;
    }
    throw new Error(`Expected ${JSON.stringify(query)} to be refused`);
  };

  it("returns the document id", () => {
    expect(validateDocumentChangeQuery(action, changeQuery())).toEqual({ documentId: DOCUMENT_ID });
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["in upper case", DOCUMENT_ID.toUpperCase()],
    ["not a UUID", "document-1"],
    ["a UUID with spaces", ` ${DOCUMENT_ID}`],
  ])("refuses an id that is %s, with the view-url message", (_label, id) => {
    expect(changeRefusalOf(changeQuery({ id }))).toBe(ID_MESSAGE);
  });

  it("refuses unknown parameters, naming them", () => {
    expect(changeRefusalOf(changeQuery({ hostId: "other-host", status: "deleted" }))).toBe(
      "Unknown query parameters: hostId, status."
    );
  });

  it.each([null, [], action])("refuses the query %p", (query) => {
    expect(changeRefusalOf(query)).toBe("Document change query parameters are invalid.");
  });

  it("refuses another action", () => {
    expect(changeRefusalOf(changeQuery({ action: "list" }))).toBe(`action must be ${action}.`);
  });
});
