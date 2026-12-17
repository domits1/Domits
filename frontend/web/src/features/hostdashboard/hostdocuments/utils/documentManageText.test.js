import en from "../../../../content/en.json";
import { DocumentApiError } from "../services/documentService";
import { DOCUMENT_MANAGE_ACTIONS } from "./documentConstants";
import { manageFailure } from "./documentManageText";

const t = en.hostDocuments;

const apiError = (status, serverMessage = "raw server message") =>
  new DocumentApiError(serverMessage, { status, serverMessage });

describe("manageFailure", () => {
  test.each(Object.values(DOCUMENT_MANAGE_ACTIONS))(
    "says the document is gone on 404 when it was asked to %s",
    (action) => {
      expect(manageFailure(apiError(404), action, t)).toEqual({ isGone: true, text: t.manage.errors.notFound });
    }
  );

  test.each(Object.values(DOCUMENT_MANAGE_ACTIONS))(
    "gives the conflict text on 409 when it was asked to %s",
    (action) => {
      expect(manageFailure(apiError(409), action, t)).toEqual({ isGone: false, text: t.manage.errors.conflict });
    }
  );

  test.each([
    [401, t.errorSignedOut],
    [403, t.errorForbidden],
  ])("gives the access text on %s", (status, text) => {
    expect(manageFailure(apiError(status), DOCUMENT_MANAGE_ACTIONS.ARCHIVE, t)).toEqual({ isGone: false, text });
  });

  test.each(Object.values(DOCUMENT_MANAGE_ACTIONS))("gives the generic text of %s for any other failure", (action) => {
    expect(manageFailure(apiError(500), action, t)).toEqual({ isGone: false, text: t.manage.errors[action] });
    expect(manageFailure(new TypeError("Failed to fetch"), action, t)).toEqual({
      isGone: false,
      text: t.manage.errors[action],
    });
  });

  test("never shows the server text, not even for a 400", () => {
    const failure = manageFailure(apiError(400, "id must be the id of a document, in lower case."), "delete", t);

    expect(failure).toEqual({ isGone: false, text: t.manage.errors.delete });
  });
});
