import { resolveDocumentContent } from "./documentContent";

jest.mock("../../../../content/en.json", () => ({ hostDocuments: { title: "Documents" } }));
jest.mock("../../../../content/nl.json", () => ({ hostDocuments: { title: "Documenten" } }));
jest.mock("../../../../content/de.json", () => ({ hostOwners: { title: "Eigentümer" } }));
jest.mock("../../../../content/es.json", () => ({ hostDocuments: { title: "Documentos" } }));

describe("resolveDocumentContent", () => {
  test.each([
    ["en", "Documents"],
    ["nl", "Documenten"],
    ["es", "Documentos"],
  ])("gives the %s texts", (language, title) => {
    expect(resolveDocumentContent(language)).toEqual({ activeLanguage: language, t: { title } });
  });

  test.each([
    ["a language without document texts", "de"],
    ["an unknown language", "fr"],
    ["no language", undefined],
  ])("falls back to English for %s", (_label, language) => {
    expect(resolveDocumentContent(language)).toEqual({ activeLanguage: "en", t: { title: "Documents" } });
  });
});
