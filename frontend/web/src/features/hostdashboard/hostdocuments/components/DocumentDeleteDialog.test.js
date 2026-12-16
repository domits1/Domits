import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import en from "../../../../content/en.json";
import DocumentDeleteDialog from "./DocumentDeleteDialog";

const t = en.hostDocuments;
const DOCUMENT_ID = "5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const TITLE = "Lease 2026";

const renderDialog = (props = {}) => {
  const onCancel = jest.fn();
  const onConfirm = jest.fn();
  const view = render(
    <DocumentDeleteDialog
      documentId={DOCUMENT_ID}
      title={TITLE}
      t={t}
      isDeleting={false}
      error={null}
      onCancel={onCancel}
      onConfirm={onConfirm}
      {...props}
    />
  );
  return { ...view, onCancel, onConfirm, dialog: screen.getByRole("dialog", { name: t.manage.dialog.title }) };
};

const cancelButton = (dialog) => within(dialog).getByRole("button", { name: t.manage.dialog.cancel });
const confirmButton = (dialog, name = t.manage.dialog.confirm) => within(dialog).getByRole("button", { name });
const closeButton = (dialog) => within(dialog).getByRole("button", { name: t.manage.dialog.close });

describe("DocumentDeleteDialog", () => {
  test("is a modal dialog named by its title that names the document", () => {
    const { dialog } = renderDialog();

    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toHaveAttribute("open");
    expect(dialog).toHaveAccessibleDescription(t.manage.dialog.message.replace("{title}", TITLE));
  });

  test("puts the focus on Cancel first", () => {
    const { dialog } = renderDialog();

    expect(cancelButton(dialog)).toHaveFocus();
  });

  test("confirms with the Delete button", () => {
    const { dialog, onConfirm, onCancel } = renderDialog();

    fireEvent.click(confirmButton(dialog));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  test.each([
    ["Cancel", (dialog) => fireEvent.click(cancelButton(dialog))],
    ["the close button", (dialog) => fireEvent.click(closeButton(dialog))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("closes with %s when it is not deleting", (_label, close) => {
    const { dialog, onCancel, onConfirm } = renderDialog();

    close(dialog);

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test("ignores other keys", () => {
    const { onCancel } = renderDialog();

    fireEvent.keyDown(document, { key: "Enter" });

    expect(onCancel).not.toHaveBeenCalled();
  });

  test("disables every button and shows the busy label while deleting", () => {
    const { dialog } = renderDialog({ isDeleting: true });

    expect(cancelButton(dialog)).toBeDisabled();
    expect(closeButton(dialog)).toBeDisabled();
    expect(confirmButton(dialog, t.manage.dialog.deleting)).toBeDisabled();
  });

  test("does not close with Escape while deleting", () => {
    const { onCancel } = renderDialog({ isDeleting: true });

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onCancel).not.toHaveBeenCalled();
  });

  test("shows an error inside the dialog as an alert", () => {
    const { dialog } = renderDialog({ error: t.manage.errors.delete });

    expect(within(dialog).getByRole("alert")).toHaveTextContent(t.manage.errors.delete);
  });

  test("shows no alert without an error", () => {
    const { dialog } = renderDialog();

    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  test("stops listening for Escape once it is gone", () => {
    const { onCancel, unmount } = renderDialog();

    unmount();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(onCancel).not.toHaveBeenCalled();
  });
});
