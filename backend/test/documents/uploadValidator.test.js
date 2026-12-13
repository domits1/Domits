import fc from "fast-check";
import {
  ALLOWED_DOCUMENT_TYPES,
  MAX_DOCUMENT_BYTES,
  validateUpload,
} from "../../functions/documents/business/validation/uploadValidator.js";
import { BadRequestException } from "../../functions/documents/util/exception/badRequestException.js";

const VALID_TYPE = "application/pdf";
const VALID_SIZE = "4096";
const SIZE_FORMAT_MESSAGE = "fileSize must be the size of the file in bytes.";

const refusalOf = (fileType, fileSize) => {
  try {
    validateUpload(fileType, fileSize);
  } catch (error) {
    return error;
  }
  throw new Error(`Expected ${fileType} of ${fileSize} bytes to be refused`);
};

describe("the document upload validator", () => {
  const CONFIRMED_TYPES = [
    ["application/pdf", "pdf"],
    ["application/msword", "doc"],
    ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"],
    ["text/plain", "txt"],
    ["image/jpeg", "jpg"],
    ["image/png", "png"],
  ];

  it("allows exactly the confirmed types, in order", () => {
    expect(Object.entries(ALLOWED_DOCUMENT_TYPES)).toEqual(CONFIRMED_TYPES);
  });

  test.each(CONFIRMED_TYPES)("accepts %s and names it .%s", (fileType, extension) => {
    expect(validateUpload(fileType, VALID_SIZE)).toEqual({ contentType: fileType, contentLength: 4096, extension });
  });

  test.each([
    "image/gif",
    "image/webp",
    "image/heic",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "text/html",
    "application/x-msdownload",
    "APPLICATION/PDF",
    "application/pdf; charset=binary",
    "",
    undefined,
    null,
    "constructor",
    "__proto__",
    "toString",
  ])("refuses the type %p with 400", (fileType) => {
    const refusal = refusalOf(fileType, VALID_SIZE);

    expect(refusal).toBeInstanceOf(BadRequestException);
    expect(refusal.statusCode).toBe(400);
  });

  it("names every accepted type in the refusal", () => {
    expect(refusalOf("image/gif", VALID_SIZE).message).toBe(
      "Only PDF, DOC, DOCX, TXT, JPG and PNG files can be uploaded. Choose a file of one of these types."
    );
  });

  test.each([undefined, null, "", "abc", "1.5", "-1", "1e3", " 12", "12 ", "0x10", "1234567890123", 4096])(
    "refuses the size %p as not a whole number of bytes",
    (fileSize) => {
      expect(refusalOf(VALID_TYPE, fileSize)).toMatchObject({ statusCode: 400, message: SIZE_FORMAT_MESSAGE });
    }
  );

  test.each(["0", "000"])("refuses the empty size %p", (fileSize) => {
    expect(refusalOf(VALID_TYPE, fileSize)).toMatchObject({
      statusCode: 400,
      message: "An empty file cannot be uploaded. Choose a file that has content.",
    });
  });

  it("accepts a file of exactly 5 MB and refuses one byte more", () => {
    expect(validateUpload(VALID_TYPE, "5242880").contentLength).toBe(5242880);

    expect(refusalOf(VALID_TYPE, "5242881")).toMatchObject({
      statusCode: 400,
      message: "A document can be at most 5 MB. Choose a smaller file.",
    });
  });

  it("accepts every size from one byte up to the limit, as that number of bytes", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: MAX_DOCUMENT_BYTES }), (size) => {
        expect(validateUpload(VALID_TYPE, String(size)).contentLength).toBe(size);
      })
    );
  });

  it("refuses every whole size above the limit", () => {
    fc.assert(
      fc.property(fc.integer({ min: MAX_DOCUMENT_BYTES + 1, max: 999_999_999_999 }), (size) => {
        expect(refusalOf(VALID_TYPE, String(size)).statusCode).toBe(400);
      })
    );
  });
});
