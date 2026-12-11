import fs from "fs";
import path from "path";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
  DOCUMENT_EXTENSION_ALIASES,
  DOCUMENT_UPLOAD_TYPES,
  MAX_DESCRIPTION_LENGTH,
  MAX_DOCUMENT_BYTES,
  MAX_FILE_NAME_LENGTH,
  MAX_TITLE_LENGTH,
  OWNER_ENTITY_TYPE,
  PROPERTY_ENTITY_TYPE,
} from "./documentConstants";

const BACKEND_DOCUMENTS = path.resolve(__dirname, "../../../../../../../backend/functions/documents");
const BACKEND_CONSTANTS = path.join(BACKEND_DOCUMENTS, "util/constant/documentConstants.js");
const BACKEND_UPLOAD_VALIDATOR = path.join(BACKEND_DOCUMENTS, "business/validation/uploadValidator.js");

const WHOLE_NUMBER = /^\d+$/;

const backendSource = (file) => fs.readFileSync(file, "utf8");

const quotedValues = (text) => [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);

const findDeclaration = (file, name, pattern) => {
  const match = new RegExp(String.raw`export const ${name} = ${pattern};`).exec(backendSource(file));
  if (!match) {
    throw new Error(`${name} was not found in ${file}`);
  }
  return match[1];
};

const backendList = (name) =>
  quotedValues(findDeclaration(BACKEND_CONSTANTS, name, String.raw`Object\.freeze\(\[([^\]]*)\]\)`));

const backendString = (name) => findDeclaration(BACKEND_CONSTANTS, name, `"([^"]+)"`);

const backendEntries = (file, name) =>
  [...findDeclaration(file, name, String.raw`Object\.freeze\(\{([^}]*)\}\)`).matchAll(/"([^"]+)":\s*"([^"]+)"/g)].map(
    (match) => [match[1], match[2]]
  );

const productOf = (expression, name) => {
  const factors = expression.split("*").map((factor) => factor.trim());
  if (!factors.every((factor) => WHOLE_NUMBER.test(factor))) {
    throw new Error(`${name} is "${expression}", which is not a product of whole numbers`);
  }
  return factors.reduce((product, factor) => product * Number(factor), 1);
};

const backendNumber = (file, name) => productOf(findDeclaration(file, name, String.raw`([\d\s*]+)`), name);

describe("document constants", () => {
  test("mirror the backend categories, in the same order", () => {
    expect(DOCUMENT_CATEGORIES).toEqual(backendList("DOCUMENT_CATEGORIES"));
  });

  test("mirror the backend link types", () => {
    expect(PROPERTY_ENTITY_TYPE).toBe(backendString("PROPERTY_ENTITY_TYPE"));
    expect(OWNER_ENTITY_TYPE).toBe(backendString("OWNER_ENTITY_TYPE"));
  });

  test("require an expiration date only for known categories", () => {
    expect(CATEGORIES_REQUIRING_EXPIRATION_DATE.every((category) => DOCUMENT_CATEGORIES.includes(category))).toBe(true);
  });

  test("mirror the backend upload types and their extensions, in the same order", () => {
    const backendTypes = backendEntries(BACKEND_UPLOAD_VALIDATOR, "ALLOWED_DOCUMENT_TYPES");

    expect(backendTypes.length).toBeGreaterThan(0);
    expect(Object.entries(DOCUMENT_UPLOAD_TYPES)).toEqual(backendTypes);
  });

  test("maps every extension alias to an allowed extension", () => {
    expect(
      Object.values(DOCUMENT_EXTENSION_ALIASES).every((extension) =>
        Object.values(DOCUMENT_UPLOAD_TYPES).includes(extension)
      )
    ).toBe(true);
  });

  test("mirror the backend size limit, evaluated as a number", () => {
    expect(MAX_DOCUMENT_BYTES).toBe(backendNumber(BACKEND_UPLOAD_VALIDATOR, "MAX_DOCUMENT_BYTES"));
  });

  test.each([
    ["MAX_TITLE_LENGTH", MAX_TITLE_LENGTH],
    ["MAX_FILE_NAME_LENGTH", MAX_FILE_NAME_LENGTH],
    ["MAX_DESCRIPTION_LENGTH", MAX_DESCRIPTION_LENGTH],
  ])("mirror the backend %s", (name, value) => {
    expect(value).toBe(backendNumber(BACKEND_CONSTANTS, name));
  });

  test("cannot be changed at runtime", () => {
    expect(Object.isFrozen(DOCUMENT_CATEGORIES)).toBe(true);
    expect(Object.isFrozen(CATEGORIES_REQUIRING_EXPIRATION_DATE)).toBe(true);
    expect(Object.isFrozen(DOCUMENT_UPLOAD_TYPES)).toBe(true);
  });
});
