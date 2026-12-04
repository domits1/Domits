import fs from "fs";
import path from "path";
import {
  CATEGORIES_REQUIRING_EXPIRATION_DATE,
  DOCUMENT_CATEGORIES,
  OWNER_ENTITY_TYPE,
  PROPERTY_ENTITY_TYPE,
} from "./documentConstants";

const BACKEND_CONSTANTS = path.resolve(
  __dirname,
  "../../../../../../../backend/functions/documents/util/constant/documentConstants.js"
);

const backendSource = () => fs.readFileSync(BACKEND_CONSTANTS, "utf8");

const quotedValues = (text) => [...text.matchAll(/"([^"]+)"/g)].map((match) => match[1]);

const backendList = (name) => {
  const match = new RegExp(String.raw`export const ${name} = Object\.freeze\(\[([^\]]*)\]\)`).exec(backendSource());
  if (!match) {
    throw new Error(`${name} was not found in ${BACKEND_CONSTANTS}`);
  }
  return quotedValues(match[1]);
};

const backendString = (name) => {
  const match = new RegExp(`export const ${name} = "([^"]+)";`).exec(backendSource());
  if (!match) {
    throw new Error(`${name} was not found in ${BACKEND_CONSTANTS}`);
  }
  return match[1];
};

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

  test("cannot be changed at runtime", () => {
    expect(Object.isFrozen(DOCUMENT_CATEGORIES)).toBe(true);
    expect(Object.isFrozen(CATEGORIES_REQUIRING_EXPIRATION_DATE)).toBe(true);
  });
});
