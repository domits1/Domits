import { validateListDocumentsQuery } from "../../functions/documents/business/validation/documentQueryValidator.js";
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
    expect(validateListDocumentsQuery(listQuery())).toEqual({ category: null, entity: null });
  });

  it.each(DOCUMENT_CATEGORIES)("accepts the category %s", (category) => {
    expect(validateListDocumentsQuery(listQuery({ category }))).toEqual({ category, entity: null });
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
    });
  });

  it("returns an owner filter together with a category", () => {
    const query = listQuery({ category: "insurance", entity_type: "owner", entity_id: OWNER_ID });

    expect(validateListDocumentsQuery(query)).toEqual({
      category: "insurance",
      entity: { entity_type: "owner", entity_id: OWNER_ID },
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
