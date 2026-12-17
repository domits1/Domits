import { getDocumentApiUrl } from "./documentApiConfig";

const ORIGINAL_ENV = process.env;

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

afterAll(() => {
  process.env = ORIGINAL_ENV;
});

describe("getDocumentApiUrl", () => {
  test("returns the configured URL, trimmed", () => {
    process.env.REACT_APP_DOCUMENTS_API_URL = "  https://documents.example.test/default/documents  ";

    expect(getDocumentApiUrl()).toBe("https://documents.example.test/default/documents");
  });

  test.each([
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])("throws a clear error when the variable is %s", (_label, value) => {
    if (value === undefined) {
      delete process.env.REACT_APP_DOCUMENTS_API_URL;
    } else {
      process.env.REACT_APP_DOCUMENTS_API_URL = value;
    }

    expect(() => getDocumentApiUrl()).toThrow(
      "REACT_APP_DOCUMENTS_API_URL is not set. Add the documents API URL to the environment."
    );
  });

  test.each([
    ["a relative path", "/documents"],
    ["plain http", "http://documents.example.test/default/documents"],
    ["not a URL", "documents api"],
  ])("throws when the variable is %s", (_label, value) => {
    process.env.REACT_APP_DOCUMENTS_API_URL = value;

    expect(() => getDocumentApiUrl()).toThrow("REACT_APP_DOCUMENTS_API_URL must be an absolute https URL.");
  });
});
