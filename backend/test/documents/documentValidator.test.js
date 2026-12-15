import { validateCreateDocument } from "../../functions/documents/business/validation/documentValidator.js";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
} from "../../functions/documents/util/constant/documentConstants.js";
import { BadRequestException } from "../../functions/documents/util/exception/badRequestException.js";

const HOST = "host-1";
const VERSION_ID = "3f2b6c1e-8a4d-4b7e-9c2f-1a2b3c4d5e6f";
const OWNER_ID = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const KEY = `documents/${HOST}/${VERSION_ID}.pdf`;

const CONFIRMED_CATEGORIES = [
  "ownership_property",
  "agreements_contracts",
  "financial_documents",
  "tax_legal",
  "insurance",
  "maintenance_inspections",
  "compliance_safety",
  "identity_verification",
  "property_information",
  "other_documents",
];

const LINK_MESSAGE = "Each link needs an entity_type of property or owner and an entity_id of 1 to 255 characters.";

const LEASE_END = 1821536000000;

const bodyWith = (fields) => ({
  key: KEY,
  file_name: "Lease 2026.pdf",
  category: "agreements_contracts",
  expiration_date: LEASE_END,
  ...fields,
});

const refusalOf = (body, hostId = HOST) => {
  try {
    validateCreateDocument(body, hostId);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.statusCode).toBe(400);
    return error.message;
  }
  throw new Error(`Expected ${JSON.stringify(body)} to be refused`);
};

describe("validateCreateDocument", () => {
  it("returns the required fields, the version id from the key, and the defaults", () => {
    expect(validateCreateDocument(bodyWith({}), HOST)).toEqual({
      key: KEY,
      version_id: VERSION_ID,
      file_name: "Lease 2026.pdf",
      category: "agreements_contracts",
      title: "Lease 2026.pdf",
      description: null,
      issue_date: null,
      expiration_date: LEASE_END,
      links: [],
    });
  });

  it("returns every optional field it is given", () => {
    const body = bodyWith({
      title: "  Lease  ",
      description: "Signed by both parties.",
      issue_date: 1790000000000,
      expiration_date: 1821536000000,
      links: [
        { entity_type: "property", entity_id: "property-1" },
        { entity_type: "owner", entity_id: OWNER_ID },
      ],
    });

    expect(validateCreateDocument(body, HOST)).toMatchObject({
      title: "Lease",
      description: "Signed by both parties.",
      issue_date: 1790000000000,
      expiration_date: 1821536000000,
      links: [
        { entity_type: "property", entity_id: "property-1" },
        { entity_type: "owner", entity_id: OWNER_ID },
      ],
    });
  });

  test.each([null, undefined, [], "body", 5])("refuses the body %p", (body) => {
    expect(refusalOf(body)).toBe("Request body must be a JSON object.");
  });

  test.each([
    [{ host_id: "host-2" }, "Unknown or read-only fields: host_id."],
    [{ id: "x", version_number: 2 }, "Unknown or read-only fields: id, version_number."],
    [{ mime_type: "application/pdf" }, "Unknown or read-only fields: mime_type."],
    [{ file_size: 10 }, "Unknown or read-only fields: file_size."],
  ])("refuses the fields of %p", (fields, message) => {
    expect(refusalOf(bodyWith(fields))).toBe(message);
  });

  describe("key", () => {
    test.each(["pdf", "doc", "docx", "txt", "jpg", "png"])(
      "accepts a key of the host with the extension %s",
      (extension) => {
        const key = `documents/${HOST}/${VERSION_ID}.${extension}`;

        expect(validateCreateDocument(bodyWith({ key }), HOST)).toMatchObject({ key, version_id: VERSION_ID });
      }
    );

    test.each([
      `documents/host-2/${VERSION_ID}.pdf`,
      `documents/host-10/${VERSION_ID}.pdf`,
      `documents/${HOST}/sub/${VERSION_ID}.pdf`,
      `documents/${HOST}/../host-2/${VERSION_ID}.pdf`,
      `${HOST}/${VERSION_ID}.pdf`,
      `/documents/${HOST}/${VERSION_ID}.pdf`,
      `documents/${HOST}/${VERSION_ID.toUpperCase()}.pdf`,
      `documents/${HOST}/not-a-uuid.pdf`,
      `documents/${HOST}/${VERSION_ID}.webp`,
      `documents/${HOST}/${VERSION_ID}.PDF`,
      `documents/${HOST}/${VERSION_ID}.pdf.exe`,
      `documents/${HOST}/${VERSION_ID}`,
      undefined,
      42,
    ])("refuses the key %p", (key) => {
      expect(refusalOf(bodyWith({ key }))).toBe(
        "key must be the key that upload-url returned to you. Request a new upload link and upload the file again."
      );
    });

    it("refuses the key of the body when it belongs to another host than the caller", () => {
      expect(refusalOf(bodyWith({}), "host-2")).toMatch(/^key must be the key that upload-url returned/);
    });
  });

  describe("file_name", () => {
    test.each([
      ["  Lease.pdf  ", "Lease.pdf"],
      ["a".repeat(255), "a".repeat(255)],
      ["😀".repeat(255), "😀".repeat(255)],
    ])("accepts %p as %p", (fileName, expected) => {
      expect(validateCreateDocument(bodyWith({ file_name: fileName }), HOST).file_name).toBe(expected);
    });

    test.each([undefined, null, "", "   ", "a".repeat(256), "a/b.pdf", "a\\b.pdf", "a\u0000b.pdf", "a\u007fb.pdf", 5])(
      "refuses %p",
      (fileName) => {
        expect(refusalOf(bodyWith({ file_name: fileName }))).toBe(
          "file_name is required: 1 to 255 characters, without / or \\ or control characters."
        );
      }
    );
  });

  describe("category", () => {
    it("allows exactly the confirmed categories, in order", () => {
      expect(DOCUMENT_CATEGORIES).toEqual(CONFIRMED_CATEGORIES);
    });

    test.each(CONFIRMED_CATEGORIES)("accepts %s", (category) => {
      expect(validateCreateDocument(bodyWith({ category }), HOST).category).toBe(category);
    });

    test.each([undefined, null, "", "Insurance", "other", "constructor", "toString", 5])("refuses %p", (category) => {
      expect(refusalOf(bodyWith({ category }))).toBe(`category must be one of: ${CONFIRMED_CATEGORIES.join(", ")}.`);
    });
  });

  describe("title", () => {
    test.each([undefined, null])("defaults to the trimmed file_name when it is %p", (title) => {
      expect(validateCreateDocument(bodyWith({ title, file_name: " Deed.pdf " }), HOST).title).toBe("Deed.pdf");
    });

    it("accepts 255 characters", () => {
      expect(validateCreateDocument(bodyWith({ title: "t".repeat(255) }), HOST).title).toBe("t".repeat(255));
    });

    test.each(["", "   ", "t".repeat(256), 5, "Lease\u0000", "Lea\tse", "Lea\nse", "Lea\u007fse"])(
      "refuses %p",
      (title) => {
        expect(refusalOf(bodyWith({ title }))).toBe("title must be 1 to 255 characters, without control characters.");
      }
    );
  });

  describe("description", () => {
    test.each(["d".repeat(2000), "Line one\nLine two", "Column\tvalue\r\n"])("accepts %p", (description) => {
      expect(validateCreateDocument(bodyWith({ description }), HOST).description).toBe(description);
    });

    test.each(["d".repeat(2001), 5, {}, "Signed\u0000", "Signed\u0007", "Signed\u007f"])(
      "refuses %p",
      (description) => {
        expect(refusalOf(bodyWith({ description }))).toBe(
          "description must be text of at most 2000 characters, without control characters other than tabs and line breaks."
        );
      }
    );
  });

  describe("dates", () => {
    test.each(["issue_date", "expiration_date"])("%s accepts 0 and a safe integer", (field) => {
      expect(validateCreateDocument(bodyWith({ [field]: 0 }), HOST)[field]).toBe(0);
      expect(validateCreateDocument(bodyWith({ [field]: 1790000000000 }), HOST)[field]).toBe(1790000000000);
    });

    test.each([
      ["issue_date", -1],
      ["issue_date", 1.5],
      ["issue_date", "1790000000000"],
      ["expiration_date", Number.MAX_SAFE_INTEGER + 1],
      ["expiration_date", Number.NaN],
      ["expiration_date", true],
    ])("%s refuses %p", (field, value) => {
      expect(refusalOf(bodyWith({ [field]: value }))).toBe(`${field} must be a date in epoch milliseconds.`);
    });

    it("refuses an expiration_date before the issue_date", () => {
      expect(refusalOf(bodyWith({ issue_date: 1790000000001, expiration_date: 1790000000000 }))).toBe(
        "expiration_date cannot be before issue_date."
      );
    });

    it("accepts an expiration_date equal to the issue_date", () => {
      const dates = { issue_date: 1790000000000, expiration_date: 1790000000000 };

      expect(validateCreateDocument(bodyWith(dates), HOST)).toMatchObject(dates);
    });
  });

  describe("expiration_date required by category", () => {
    test.each([
      ["missing", undefined],
      ["null", null],
    ])("refuses an agreements_contracts document whose expiration_date is %s", (_label, expirationDate) => {
      expect(refusalOf(bodyWith({ expiration_date: expirationDate }))).toBe(
        "expiration_date is required for the category agreements_contracts."
      );
    });

    it("accepts an agreements_contracts document with an expiration_date", () => {
      expect(validateCreateDocument(bodyWith({}), HOST)).toMatchObject({
        category: "agreements_contracts",
        expiration_date: LEASE_END,
      });
    });

    test.each(CONFIRMED_CATEGORIES.filter((category) => category !== "agreements_contracts"))(
      "still accepts %s without an expiration_date",
      (category) => {
        expect(validateCreateDocument(bodyWith({ category, expiration_date: undefined }), HOST).expiration_date).toBe(
          null
        );
      }
    );

    it("requires a date only for the categories that need one", () => {
      expect(CATEGORIES_REQUIRING_EXPIRATION_DATE).toEqual(["agreements_contracts"]);
      expect(Object.isFrozen(CATEGORIES_REQUIRING_EXPIRATION_DATE)).toBe(true);
    });
  });

  describe("links", () => {
    const propertyLink = (index) => ({ entity_type: "property", entity_id: `property-${index}` });

    test.each([undefined, null])("are empty when links is %p", (links) => {
      expect(validateCreateDocument(bodyWith({ links }), HOST).links).toEqual([]);
    });

    it("accepts 20 links", () => {
      const links = Array.from({ length: 20 }, (_, index) => propertyLink(index));

      expect(validateCreateDocument(bodyWith({ links }), HOST).links).toEqual(links);
    });

    test.each([[Array.from({ length: 21 }, (_, index) => propertyLink(index))], ["property-1"], [{}]])(
      "refuses links %#",
      (links) => {
        expect(refusalOf(bodyWith({ links }))).toBe("links must be a list of at most 20 links.");
      }
    );

    test.each([
      "property-1",
      null,
      { entity_type: "booking", entity_id: "booking-1" },
      { entity_type: "Property", entity_id: "property-1" },
      { entity_type: "property" },
      { entity_type: "property", entity_id: "" },
      { entity_type: "property", entity_id: 5 },
      { entity_type: "property", entity_id: "p".repeat(256) },
    ])("refuses the link %p", (link) => {
      expect(refusalOf(bodyWith({ links: [link] }))).toBe(LINK_MESSAGE);
    });

    it("refuses a link with another field", () => {
      const link = { entity_type: "property", entity_id: "property-1", host_id: "host-2" };

      expect(refusalOf(bodyWith({ links: [link] }))).toBe("Unknown or read-only fields: host_id.");
    });

    test.each(["owner-1", `${OWNER_ID}x`, "9d8c7b6a5f4e4d3c8b2a1f0e9d8c7b6a", OWNER_ID.toUpperCase()])(
      "refuses the owner id %p",
      (entityId) => {
        expect(refusalOf(bodyWith({ links: [{ entity_type: "owner", entity_id: entityId }] }))).toBe(
          "An owner link needs the id of the owner, in lower case."
        );
      }
    );

    it("refuses the same link twice", () => {
      const links = [propertyLink(1), propertyLink(1)];

      expect(refusalOf(bodyWith({ links }))).toBe("Each link can only be given once.");
    });

    it("accepts the same id for a property and an owner", () => {
      const links = [
        { entity_type: "property", entity_id: OWNER_ID },
        { entity_type: "owner", entity_id: OWNER_ID },
      ];

      expect(validateCreateDocument(bodyWith({ links }), HOST).links).toEqual(links);
    });
  });
});
