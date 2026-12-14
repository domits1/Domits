import en from "../../../../content/en.json";
import { DocumentApiError } from "../services/documentService";
import { fileErrorText } from "./documentFileText";

const t = en.hostDocuments;

const apiError = (status, serverMessage = null) =>
  new DocumentApiError(serverMessage ?? `The documents request failed with status ${status}.`, {
    status,
    serverMessage,
  });

describe("fileErrorText", () => {
  test("says the file is no longer available for a 404, not the server message", () => {
    expect(fileErrorText(apiError(404, "This document has no file to open."), t)).toBe(t.fileNotFound);
  });

  test("asks to sign in again for a 401", () => {
    expect(fileErrorText(apiError(401), t)).toBe(t.errorSignedOut);
  });

  test("says only hosts can view documents for a 403", () => {
    expect(fileErrorText(apiError(403), t)).toBe(t.errorForbidden);
  });

  test.each([
    ["a 400 with a server message", apiError(400, "disposition must be inline or attachment.")],
    ["a 500", apiError(500)],
    ["an unreadable response", apiError(null)],
    ["a network error", new TypeError("Failed to fetch")],
    ["no error", undefined],
  ])("gives the generic file error for %s", (_label, error) => {
    expect(fileErrorText(error, t)).toBe(t.fileError);
  });
});
