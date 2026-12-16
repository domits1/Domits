import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import en from "../../../../content/en.json";
import { DocumentApiError, archiveDocument, deleteDocument, unarchiveDocument } from "../services/documentService";
import { DOCUMENT_VIEWS } from "../utils/documentConstants";
import DocumentManageActions from "./DocumentManageActions";

jest.mock("../services/documentService", () => {
  const actual = jest.requireActual("../services/documentService");
  return {
    DocumentApiError: actual.DocumentApiError,
    archiveDocument: jest.fn(),
    unarchiveDocument: jest.fn(),
    deleteDocument: jest.fn(),
  };
});

const t = en.hostDocuments;

const LEASE = Object.freeze({ id: "5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e", title: "Lease 2026" });
const POLICY = Object.freeze({ id: "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", title: "Fire insurance" });

const apiError = (status) =>
  new DocumentApiError("raw server message", { status, serverMessage: "raw server message" });

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const fill = (template, title) => template.replace("{title}", title);

const renderActions = ({ view = DOCUMENT_VIEWS.ACTIVE, documents = [LEASE] } = {}) => {
  const onRemoved = jest.fn();
  render(
    <>
      {documents.map((document) => (
        <DocumentManageActions key={document.id} document={document} view={view} t={t} onRemoved={onRemoved} />
      ))}
    </>
  );
  return { onRemoved };
};

const button = (action, title = LEASE.title) =>
  screen.getByRole("button", { name: fill(t.manage.labels[action], title) });

beforeEach(() => {
  archiveDocument.mockImplementation(async (id) => ({ id, status: "archived" }));
  unarchiveDocument.mockImplementation(async (id) => ({ id, status: "active" }));
  deleteDocument.mockImplementation(async (id) => ({ id, status: "deleted" }));
});

describe("DocumentManageActions", () => {
  test("offers Archive and Delete in the documents view, named after the document", () => {
    renderActions();

    expect(button("archive")).toHaveTextContent(t.manage.actions.archive);
    expect(button("delete")).toHaveTextContent(t.manage.actions.delete);
    expect(screen.queryByRole("button", { name: fill(t.manage.labels.restore, LEASE.title) })).toBeNull();
  });

  test("offers Restore and Delete in the archived view", () => {
    renderActions({ view: DOCUMENT_VIEWS.ARCHIVED });

    expect(button("restore")).toHaveTextContent(t.manage.actions.restore);
    expect(button("delete")).toHaveTextContent(t.manage.actions.delete);
    expect(screen.queryByRole("button", { name: fill(t.manage.labels.archive, LEASE.title) })).toBeNull();
  });

  test("archives at once and hands the card's id and the success text to the page", async () => {
    const { onRemoved } = renderActions();

    fireEvent.click(button("archive"));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(LEASE.id, fill(t.manage.done.archive, LEASE.title)));
    expect(archiveDocument).toHaveBeenCalledWith(LEASE.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("restores at once in the archived view", async () => {
    const { onRemoved } = renderActions({ view: DOCUMENT_VIEWS.ARCHIVED });

    fireEvent.click(button("restore"));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(LEASE.id, fill(t.manage.done.restore, LEASE.title)));
    expect(unarchiveDocument).toHaveBeenCalledWith(LEASE.id);
  });

  test("hands the id it asked for to the page, not an id from the answer", async () => {
    archiveDocument.mockResolvedValueOnce({ id: POLICY.id });
    const { onRemoved } = renderActions();

    fireEvent.click(button("archive"));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(LEASE.id, expect.any(String)));
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  test("shows the busy label and disables only this card's buttons while it runs", async () => {
    const pending = deferred();
    archiveDocument.mockReturnValueOnce(pending.promise);
    const { onRemoved } = renderActions({ documents: [LEASE, POLICY] });

    fireEvent.click(button("archive"));

    expect(button("archive")).toHaveTextContent(t.manage.busy.archive);
    expect(button("archive")).toBeDisabled();
    expect(button("delete")).toBeDisabled();
    expect(button("archive", POLICY.title)).toBeEnabled();
    expect(button("delete", POLICY.title)).toBeEnabled();

    pending.resolve({ id: LEASE.id });
    await waitFor(() => expect(onRemoved).toHaveBeenCalledTimes(1));
  });

  test("asks before deleting and deletes nothing until confirmed", () => {
    renderActions();

    fireEvent.click(button("delete"));

    const dialog = screen.getByRole("dialog", { name: t.manage.dialog.title });
    expect(within(dialog).getByText(fill(t.manage.dialog.message, LEASE.title))).toBeTruthy();
    expect(deleteDocument).not.toHaveBeenCalled();
  });

  test("deletes after confirmation, closes the dialog and hands the success text to the page", async () => {
    const { onRemoved } = renderActions();

    fireEvent.click(button("delete"));
    fireEvent.click(screen.getByRole("button", { name: t.manage.dialog.confirm }));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(LEASE.id, fill(t.manage.done.delete, LEASE.title)));
    expect(deleteDocument).toHaveBeenCalledWith(LEASE.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("cancelling the dialog deletes nothing and gives the focus back to Delete", () => {
    renderActions();

    fireEvent.click(button("delete"));
    fireEvent.click(screen.getByRole("button", { name: t.manage.dialog.cancel }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleteDocument).not.toHaveBeenCalled();
    expect(button("delete")).toHaveFocus();
  });

  test("keeps the dialog open and disabled while deleting", async () => {
    const pending = deferred();
    deleteDocument.mockReturnValueOnce(pending.promise);
    renderActions();

    fireEvent.click(button("delete"));
    fireEvent.click(screen.getByRole("button", { name: t.manage.dialog.confirm }));
    fireEvent.keyDown(document, { key: "Escape" });

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: t.manage.dialog.deleting })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: t.manage.dialog.cancel })).toBeDisabled();

    pending.resolve({ id: LEASE.id });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("keeps the dialog open with the error in it when the delete fails", async () => {
    deleteDocument.mockRejectedValueOnce(apiError(500));
    const { onRemoved } = renderActions();

    fireEvent.click(button("delete"));
    fireEvent.click(screen.getByRole("button", { name: t.manage.dialog.confirm }));

    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(t.manage.errors.delete);
    expect(within(dialog).getByRole("button", { name: t.manage.dialog.confirm })).toBeEnabled();
    expect(onRemoved).not.toHaveBeenCalled();
  });

  test("closes the dialog and hands the not-found text to the page when the document is gone", async () => {
    deleteDocument.mockRejectedValueOnce(apiError(404));
    const { onRemoved } = renderActions();

    fireEvent.click(button("delete"));
    fireEvent.click(screen.getByRole("button", { name: t.manage.dialog.confirm }));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(LEASE.id, t.manage.errors.notFound));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test.each([
    ["404", apiError(404), DOCUMENT_VIEWS.ACTIVE],
    ["404 in the archived view", apiError(404), DOCUMENT_VIEWS.ARCHIVED],
  ])("hands the card's id and the not-found text to the page on %s", async (_label, error, view) => {
    archiveDocument.mockRejectedValueOnce(error);
    unarchiveDocument.mockRejectedValueOnce(error);
    const { onRemoved } = renderActions({ view });

    fireEvent.click(button(view === DOCUMENT_VIEWS.ARCHIVED ? "restore" : "archive"));

    await waitFor(() => expect(onRemoved).toHaveBeenCalledWith(LEASE.id, t.manage.errors.notFound));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test.each([
    ["409", apiError(409), t.manage.errors.conflict],
    ["401", apiError(401), t.errorSignedOut],
    ["403", apiError(403), t.errorForbidden],
    ["500", apiError(500), t.manage.errors.archive],
    ["a network failure", new TypeError("Failed to fetch"), t.manage.errors.archive],
    ["an unreadable answer", apiError(null), t.manage.errors.archive],
  ])("keeps the card and shows why on %s", async (_label, error, text) => {
    archiveDocument.mockRejectedValueOnce(error);
    const { onRemoved } = renderActions();

    fireEvent.click(button("archive"));

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(onRemoved).not.toHaveBeenCalled();
    expect(button("archive")).toBeEnabled();
    expect(screen.queryByText("raw server message")).toBeNull();
  });

  test("shows the generic restore text when a restore fails", async () => {
    unarchiveDocument.mockRejectedValueOnce(apiError(500));
    renderActions({ view: DOCUMENT_VIEWS.ARCHIVED });

    fireEvent.click(button("restore"));

    expect(await screen.findByRole("alert")).toHaveTextContent(t.manage.errors.restore);
  });

  test("clears the error when the next action starts", async () => {
    const pending = deferred();
    archiveDocument.mockRejectedValueOnce(apiError(500)).mockReturnValueOnce(pending.promise);
    renderActions();

    fireEvent.click(button("archive"));
    await screen.findByRole("alert");
    fireEvent.click(button("archive"));

    expect(screen.queryByRole("alert")).toBeNull();
    pending.resolve({ id: LEASE.id });
    await waitFor(() => expect(button("archive")).toBeEnabled());
  });
});
