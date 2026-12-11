import { buildCreatePayload, uploadTypeOf, validateUploadFile, validateUploadForm } from "./documentUploadRules";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
  DOCUMENT_UPLOAD_TYPES,
  MAX_DESCRIPTION_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_FILE_NAME_LENGTH,
  MAX_TITLE_LENGTH,
  OWNER_ENTITY_TYPE,
  PROPERTY_ENTITY_TYPE,
} from "./documentConstants";

const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const JPEG = "image/jpeg";
const CONTRACT = CATEGORIES_REQUIRING_EXPIRATION_DATE[0];
const OPTIONAL_EXPIRATION_CATEGORY = DOCUMENT_CATEGORIES.find(
  (category) => !CATEGORIES_REQUIRING_EXPIRATION_DATE.includes(category)
);
const KEY = "documents/host-1/5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e.pdf";
const PROPERTY_ID = "property-7";
const OWNER_ID = "9D8C7B6A-5F4E-4D3C-8B2A-1F0E9D8C7B6A";

const fileOf = ({ name = "Lease 2026.pdf", type = PDF, size = 1024 } = {}) => ({ name, type, size });

const formOf = (overrides = {}) => ({
  file: fileOf(),
  category: OPTIONAL_EXPIRATION_CATEGORY,
  title: "",
  description: "",
  issueDate: "",
  expirationDate: "",
  propertyId: "",
  ownerId: "",
  ...overrides,
});

const repeat = (count) => "a".repeat(count);

describe("uploadTypeOf", () => {
  test.each(Object.keys(DOCUMENT_UPLOAD_TYPES))("keeps the allowed browser type %s", (type) => {
    expect(uploadTypeOf(fileOf({ name: "file.bin", type }))).toBe(type);
  });

  test.each([
    ["Lease.docx", DOCX],
    ["Lease.pdf", PDF],
    ["Photo.JPEG", JPEG],
    ["photo.jpeg", JPEG],
    ["Photo.JPG", JPEG],
    ["notes.v2.TXT", "text/plain"],
  ])("reads the type of %s from its extension when the browser gives none", (name, type) => {
    expect(uploadTypeOf(fileOf({ name, type: "" }))).toBe(type);
  });

  test.each([
    ["an extension that is not allowed", "setup.exe", ""],
    ["no extension", "README", ""],
    ["a name that ends in a dot", "Lease.", ""],
    ["a type that is not allowed", "Lease.pdf", "application/x-msdownload"],
    ["a type in another case", "Lease.pdf", "Application/PDF"],
    ["a type named like an object key", "Lease.pdf", "constructor"],
    ["an extension named like an object key", "Lease.constructor", ""],
  ])("refuses %s", (_label, name, type) => {
    expect(uploadTypeOf(fileOf({ name, type }))).toBeNull();
  });
});

describe("validateUploadFile", () => {
  test.each([
    ["no file", null, "required"],
    ["an empty type with .exe", fileOf({ name: "setup.exe", type: "" }), "typeNotAllowed"],
    ["a type that is not allowed", fileOf({ type: "application/zip" }), "typeNotAllowed"],
    ["0 bytes", fileOf({ size: 0 }), "empty"],
    ["5 MB + 1 byte", fileOf({ size: MAX_DOCUMENT_BYTES + 1 }), "tooLarge"],
    [
      "a type that is not allowed and too large",
      fileOf({ type: "", name: "a.exe", size: MAX_DOCUMENT_BYTES + 1 }),
      "typeNotAllowed",
    ],
  ])("refuses %s", (_label, file, errorKey) => {
    expect(validateUploadFile(file)).toBe(errorKey);
  });

  test.each([
    ["exactly 5 MB", fileOf({ size: MAX_DOCUMENT_BYTES })],
    ["1 byte", fileOf({ size: 1 })],
    ["an empty type with .docx", fileOf({ name: "Lease.docx", type: "" })],
    ["an empty type with .JPEG", fileOf({ name: "Photo.JPEG", type: "" })],
  ])("accepts %s", (_label, file) => {
    expect(validateUploadFile(file)).toBeNull();
  });

  test("reads a real browser File", () => {
    expect(validateUploadFile(new File(["%PDF-1.7"], "Lease.pdf", { type: PDF }))).toBeNull();
    expect(validateUploadFile(new File([], "Lease.pdf", { type: PDF }))).toBe("empty");
  });
});

describe("validateUploadForm", () => {
  test("accepts a filled-in form without errors", () => {
    expect(validateUploadForm(formOf())).toEqual({});
  });

  test.each([
    ["no category", { category: "" }, { category: "required" }],
    ["an unknown category", { category: "contracts" }, { category: "invalidCategory" }],
    ["a contract without expiration date", { category: CONTRACT }, { expirationDate: "required" }],
    [
      "a contract with a blank expiration date",
      { category: CONTRACT, expirationDate: "   " },
      { expirationDate: "required" },
    ],
    ["an invalid issue date", { issueDate: "2026-02-30" }, { issueDate: "invalidDate" }],
    ["an invalid expiration date", { expirationDate: "2026-02-30" }, { expirationDate: "invalidDate" }],
    [
      "a contract with an invalid expiration date",
      { category: CONTRACT, expirationDate: "2026-02-30" },
      { expirationDate: "invalidDate" },
    ],
    ["a date that is not a date input", { issueDate: "1 March 2026" }, { issueDate: "invalidDate" }],
    [
      "an expiration date before the issue date",
      { issueDate: "2026-03-02", expirationDate: "2026-03-01" },
      { expirationDate: "beforeIssueDate" },
    ],
    ["a title that is too long", { title: repeat(MAX_TITLE_LENGTH + 1) }, { title: "tooLong" }],
    ["a description that is too long", { description: repeat(MAX_DESCRIPTION_LENGTH + 1) }, { description: "tooLong" }],
    [
      "a file name that is too long",
      { file: fileOf({ name: `${repeat(MAX_FILE_NAME_LENGTH - 3)}.pdf` }) },
      { file: "invalidFileName" },
    ],
    ["a file name of only spaces", { file: fileOf({ name: "   " }) }, { file: "invalidFileName" }],
    ["no file", { file: null }, { file: "required" }],
    ["a file that is too large", { file: fileOf({ size: MAX_DOCUMENT_BYTES + 1 }) }, { file: "tooLarge" }],
  ])("refuses %s", (_label, overrides, errors) => {
    expect(validateUploadForm(formOf(overrides))).toEqual(errors);
  });

  test.each([
    ["a contract with an expiration date", { category: CONTRACT, expirationDate: "2027-03-01" }],
    ["an expiration date equal to the issue date", { issueDate: "2026-03-01", expirationDate: "2026-03-01" }],
    ["an expiration date without an issue date", { expirationDate: "2026-03-01" }],
    ["an issue date without an expiration date", { issueDate: "2026-03-01" }],
    ["a title of exactly the limit", { title: repeat(MAX_TITLE_LENGTH) }],
    ["a title of the limit with spaces around it", { title: `  ${repeat(MAX_TITLE_LENGTH)}  ` }],
    ["a title of the limit in characters outside the basic plane", { title: "😀".repeat(MAX_TITLE_LENGTH) }],
    ["a description of exactly the limit", { description: repeat(MAX_DESCRIPTION_LENGTH) }],
    ["a file name of exactly the limit", { file: fileOf({ name: `${repeat(MAX_FILE_NAME_LENGTH - 4)}.pdf` }) }],
    ["a leap day", { issueDate: "2028-02-29" }],
  ])("accepts %s", (_label, overrides) => {
    expect(validateUploadForm(formOf(overrides))).toEqual({});
  });

  test("reports every field that has an error", () => {
    expect(
      validateUploadForm(
        formOf({ file: null, category: "", title: repeat(MAX_TITLE_LENGTH + 1), issueDate: "2026-13-01" })
      )
    ).toEqual({ file: "required", category: "required", title: "tooLong", issueDate: "invalidDate" });
  });
});

describe("buildCreatePayload", () => {
  const upload = { key: KEY, file: fileOf({ name: "  Lease 2026.pdf  " }) };

  test("sends only the key, the trimmed file name and the category when nothing else is filled in", () => {
    expect(buildCreatePayload(formOf(), upload)).toEqual({
      key: KEY,
      file_name: "Lease 2026.pdf",
      category: OPTIONAL_EXPIRATION_CATEGORY,
    });
  });

  test("sends every filled-in field, with the dates as UTC-midnight numbers", () => {
    const payload = buildCreatePayload(
      formOf({
        category: CONTRACT,
        title: "  Lease  ",
        description: "  Signed by both parties.\nPage 2 attached.  ",
        issueDate: "2026-03-01",
        expirationDate: "2027-02-28",
        propertyId: PROPERTY_ID,
        ownerId: OWNER_ID,
      }),
      upload
    );

    expect(payload).toEqual({
      key: KEY,
      file_name: "Lease 2026.pdf",
      category: CONTRACT,
      title: "Lease",
      description: "Signed by both parties.\nPage 2 attached.",
      issue_date: Date.UTC(2026, 2, 1),
      expiration_date: Date.UTC(2027, 1, 28),
      links: [
        { entity_type: PROPERTY_ENTITY_TYPE, entity_id: PROPERTY_ID },
        { entity_type: OWNER_ENTITY_TYPE, entity_id: OWNER_ID.toLowerCase() },
      ],
    });
    expect(typeof payload.issue_date).toBe("number");
    expect(typeof payload.expiration_date).toBe("number");
  });

  test.each([
    ["only a property", { propertyId: PROPERTY_ID }, [{ entity_type: PROPERTY_ENTITY_TYPE, entity_id: PROPERTY_ID }]],
    ["only an owner", { ownerId: OWNER_ID }, [{ entity_type: OWNER_ENTITY_TYPE, entity_id: OWNER_ID.toLowerCase() }]],
  ])("links %s", (_label, overrides, links) => {
    expect(buildCreatePayload(formOf(overrides), upload).links).toEqual(links);
  });

  test.each([
    ["empty", ""],
    ["blank", "   "],
    ["missing", undefined],
  ])("leaves out optional fields that are %s", (_label, value) => {
    const payload = buildCreatePayload(
      formOf({
        title: value,
        description: value,
        issueDate: value,
        expirationDate: value,
        propertyId: value,
        ownerId: value,
      }),
      upload
    );

    expect(Object.keys(payload).sort()).toEqual(["category", "file_name", "key"]);
  });

  test("never sends a field that is not part of the create contract", () => {
    const payload = buildCreatePayload(
      { ...formOf(), host_id: "other-host", mime_type: "text/plain", file_size: 1, status: "archived" },
      upload
    );

    expect(Object.keys(payload).sort()).toEqual(["category", "file_name", "key"]);
  });
});
