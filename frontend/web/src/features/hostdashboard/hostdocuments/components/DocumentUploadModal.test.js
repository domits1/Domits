import React, { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import en from "../../../../content/en.json";
import { DocumentApiError, createDocument, getUploadUrl, uploadFile } from "../services/documentService";
import { UPLOAD_TIMEOUT_MS } from "../utils/documentConstants";
import { buildCreatePayload } from "../utils/documentUploadRules";
import DocumentUploadModal from "./DocumentUploadModal";

jest.mock("aws-amplify", () => ({
  Auth: {
    currentAuthenticatedUser: jest.fn(),
    currentSession: jest.fn(),
  },
}));

jest.mock("../services/documentService", () => {
  const actual = jest.requireActual("../services/documentService");
  return {
    DocumentApiError: actual.DocumentApiError,
    createDocument: jest.fn(),
    getUploadUrl: jest.fn(),
    uploadFile: jest.fn(),
  };
});

const t = en.hostDocuments;
const texts = t.upload;
const labels = texts.labels;

const ANNA = "9D8C7B6A-5F4E-4D3C-8B2A-1F0E9D8C7B6A";
const OWNERS = [
  { id: ANNA, first_name: "Anna", last_name: "de Vries", status: "active" },
  { id: "archived-owner", first_name: "Old", last_name: "Owner", status: "archived" },
];
const PROPERTY_OPTIONS = [{ value: "property-villa", title: "Villa Kalimaya" }];

const PDF_TYPE = "application/pdf";
const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const UPLOAD_URL = "https://documents-bucket.s3.eu-north-1.amazonaws.com/upload";
const KEY = "documents/host/abc.pdf";
const SECOND_KEY = "documents/host/def.pdf";

const pdfFile = (name = "lease.pdf") => new File(["%PDF-1.7 content"], name, { type: PDF_TYPE });

const apiError = (status, serverMessage = "raw server message") =>
  new DocumentApiError("raw error", { status, serverMessage });

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
};

const WITH_SIGNAL = { signal: expect.any(AbortSignal) };

const neverFinishingUpload = (_uploadUrl, _file, _fileType, { signal } = {}) =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener("abort", () => reject(new DOMException("The user aborted a request.", "AbortError")));
  });

const renderModal = () => {
  const onClose = jest.fn();
  const onSaved = jest.fn();
  const { unmount } = render(
    <DocumentUploadModal owners={OWNERS} propertyOptions={PROPERTY_OPTIONS} t={t} onClose={onClose} onSaved={onSaved} />
  );
  return { onClose, onSaved, unmount };
};

const ClosableModal = () => {
  const [isOpen, setIsOpen] = useState(true);
  return isOpen ? (
    <DocumentUploadModal
      owners={OWNERS}
      propertyOptions={PROPERTY_OPTIONS}
      t={t}
      onClose={() => setIsOpen(false)}
      onSaved={jest.fn()}
    />
  ) : null;
};

const field = (name) => screen.getByLabelText(labels[name], { exact: false });
const type = (name, value) => fireEvent.change(field(name), { target: { value } });
const chooseFile = (file) => fireEvent.change(field("file"), { target: { files: [file] } });
const submitButton = () => screen.getByRole("button", { name: texts.submit });
const cancelButton = () => screen.getByRole("button", { name: texts.cancel });
const closeButton = () => screen.getByRole("button", { name: texts.close });
const pressEscape = () => fireEvent.keyDown(document, { key: "Escape" });
const passTime = (duration) => act(async () => jest.advanceTimersByTime(duration));
const sentSignal = () => uploadFile.mock.calls[0][3].signal;

const CLOSE_ACTIONS = [
  ["Cancel", () => fireEvent.click(cancelButton())],
  ["×", () => fireEvent.click(closeButton())],
  ["Escape", pressEscape],
];
const serverAlert = () => screen.findByRole("alert");

const fillValid = (file = pdfFile()) => {
  chooseFile(file);
  type("category", "insurance");
  type("title", " Fire policy ");
};

const VALID_VALUES = (file) => ({
  file,
  category: "insurance",
  title: " Fire policy ",
  description: "",
  issueDate: "",
  expirationDate: "",
  propertyId: "",
  ownerId: "",
});

beforeEach(() => {
  getUploadUrl.mockResolvedValue({ uploadUrl: UPLOAD_URL, key: KEY });
  uploadFile.mockResolvedValue(undefined);
  createDocument.mockResolvedValue({ id: "document-1" });
});

describe("DocumentUploadModal", () => {
  test("renders every field, in a labelled modal dialog, with the file field focused", () => {
    renderModal();

    const dialog = screen.getByRole("dialog", { name: texts.title });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    Object.values(labels).forEach((label) => expect(screen.getByLabelText(label, { exact: false })).toBeTruthy());
    expect(field("file").getAttribute("type")).toBe("file");
    expect(field("description").tagName).toBe("TEXTAREA");
    expect(field("issueDate").getAttribute("type")).toBe("date");
    expect(field("expirationDate").getAttribute("type")).toBe("date");
    expect(field("file")).toHaveFocus();
  });

  test("accepts exactly the allowed types and extensions, and says so with the size limit", () => {
    renderModal();

    expect(field("file").getAttribute("accept")).toBe(
      [PDF_TYPE, "application/msword", DOCX_TYPE, "text/plain", "image/jpeg", "image/png"]
        .concat([".pdf", ".doc", ".docx", ".txt", ".jpg", ".png", ".jpeg"])
        .join(",")
    );
    expect(screen.getByText("Allowed: PDF, DOC, DOCX, TXT, JPG, PNG. Maximum 5 MB.")).toBeTruthy();
  });

  test("marks the expiration date required only for a category that needs one", () => {
    renderModal();
    const requiredName = (label) => `${label} ${texts.required}`;

    expect(field("file")).toHaveAccessibleName(requiredName(labels.file));
    expect(field("category")).toHaveAccessibleName(requiredName(labels.category));
    expect(field("expirationDate")).toHaveAccessibleName(labels.expirationDate);

    type("category", "agreements_contracts");
    expect(field("expirationDate")).toHaveAccessibleName(requiredName(labels.expirationDate));
    expect(field("expirationDate").getAttribute("aria-required")).toBe("true");

    type("category", "insurance");
    expect(field("expirationDate")).toHaveAccessibleName(labels.expirationDate);
  });

  test("offers the properties and only the owners that are not archived", () => {
    renderModal();

    const optionTexts = (name) =>
      within(field(name))
        .getAllByRole("option")
        .map((option) => option.textContent);
    const ownerOptions = optionTexts("ownerId");
    const propertyOptions = optionTexts("propertyId");

    expect(ownerOptions).toEqual([texts.noOwner, "Anna de Vries"]);
    expect(propertyOptions).toEqual([texts.noProperty, "Villa Kalimaya"]);
  });

  test("shows the errors, focuses the first invalid field and calls nothing while the form is invalid", async () => {
    renderModal();

    fireEvent.click(submitButton());

    expect(screen.getByText(texts.errors.required, { selector: "#host-documents-upload-file-error" })).toBeTruthy();
    expect(field("file").getAttribute("aria-invalid")).toBe("true");
    expect(field("file").getAttribute("aria-describedby").split(" ")).toContain("host-documents-upload-file-error");
    expect(field("category").getAttribute("aria-invalid")).toBe("true");
    expect(field("file")).toHaveFocus();

    chooseFile(pdfFile());
    type("category", "agreements_contracts");
    fireEvent.click(submitButton());

    expect(field("file").getAttribute("aria-invalid")).toBe("false");
    expect(field("expirationDate").getAttribute("aria-invalid")).toBe("true");
    expect(field("expirationDate")).toHaveFocus();
    await Promise.resolve();
    expect(getUploadUrl).not.toHaveBeenCalled();
    expect(uploadFile).not.toHaveBeenCalled();
    expect(createDocument).not.toHaveBeenCalled();
  });

  test("uploads with the signed type, then saves the payload of the form, then reports it saved", async () => {
    const { onSaved } = renderModal();
    const file = pdfFile();
    fillValid(file);
    type("propertyId", "property-villa");
    type("ownerId", ANNA);

    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(getUploadUrl).toHaveBeenCalledWith(PDF_TYPE, file.size);
    expect(uploadFile).toHaveBeenCalledWith(UPLOAD_URL, file, PDF_TYPE, WITH_SIGNAL);
    expect(createDocument).toHaveBeenCalledWith(
      buildCreatePayload({ ...VALID_VALUES(file), propertyId: "property-villa", ownerId: ANNA }, { key: KEY, file })
    );
    expect(getUploadUrl.mock.invocationCallOrder[0]).toBeLessThan(uploadFile.mock.invocationCallOrder[0]);
    expect(uploadFile.mock.invocationCallOrder[0]).toBeLessThan(createDocument.mock.invocationCallOrder[0]);
  });

  test("uses the type of the extension in both calls when the browser gives a .docx no type", async () => {
    const { onSaved } = renderModal();
    const file = new File(["word content"], "plan.docx", { type: "" });
    fillValid(file);

    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(getUploadUrl).toHaveBeenCalledWith(DOCX_TYPE, file.size);
    expect(uploadFile).toHaveBeenCalledWith(UPLOAD_URL, file, DOCX_TYPE, WITH_SIGNAL);
  });

  test("shows the phase on the button, disables every field while busy, and the close buttons only while saving", async () => {
    const upload = deferred();
    const save = deferred();
    uploadFile.mockReturnValue(upload.promise);
    createDocument.mockReturnValue(save.promise);
    const { onSaved } = renderModal();
    fillValid();

    fireEvent.click(submitButton());

    expect(await screen.findByRole("button", { name: texts.uploading })).toBeDisabled();
    Object.values(labels).forEach((label) => expect(screen.getByLabelText(label, { exact: false })).toBeDisabled());
    expect(cancelButton()).toBeEnabled();
    expect(closeButton()).toBeEnabled();

    upload.resolve();
    expect(await screen.findByRole("button", { name: texts.saving })).toBeDisabled();
    expect(cancelButton()).toBeDisabled();
    expect(closeButton()).toBeDisabled();
    expect(field("title")).toBeDisabled();
    save.resolve({ id: "document-1" });
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  test.each(CLOSE_ACTIONS)("%s closes the modal when idle", (_label, close) => {
    const { onClose } = renderModal();

    close();

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test.each(CLOSE_ACTIONS)(
    "%s while uploading aborts the upload and closes, without an error",
    async (_label, close) => {
      uploadFile.mockImplementation(neverFinishingUpload);
      const { onClose, onSaved } = renderModal();
      fillValid();
      fireEvent.click(submitButton());
      await waitFor(() => expect(uploadFile).toHaveBeenCalled());

      await act(async () => close());

      expect(sentSignal().aborted).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(createDocument).not.toHaveBeenCalled();
      expect(onSaved).not.toHaveBeenCalled();
    }
  );

  test("saves nothing when the upload still finishes after Cancel", async () => {
    const upload = deferred();
    uploadFile.mockReturnValue(upload.promise);
    renderModal();
    fillValid();
    fireEvent.click(submitButton());
    await waitFor(() => expect(uploadFile).toHaveBeenCalled());

    fireEvent.click(cancelButton());
    await act(async () => upload.resolve());

    expect(createDocument).not.toHaveBeenCalled();
  });

  test("does not send the file when Cancel comes before the upload link", async () => {
    const link = deferred();
    getUploadUrl.mockReturnValue(link.promise);
    const { onClose } = renderModal();
    fillValid();
    fireEvent.click(submitButton());

    fireEvent.click(cancelButton());
    await act(async () => link.resolve({ uploadUrl: UPLOAD_URL, key: KEY }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(uploadFile).not.toHaveBeenCalled();
    expect(createDocument).not.toHaveBeenCalled();
  });

  test.each(CLOSE_ACTIONS)("%s does nothing while saving", async (_label, close) => {
    const save = deferred();
    createDocument.mockReturnValue(save.promise);
    const { onClose, onSaved } = renderModal();
    fillValid();
    fireEvent.click(submitButton());
    await screen.findByRole("button", { name: texts.saving });

    close();

    expect(onClose).not.toHaveBeenCalled();
    expect(sentSignal().aborted).toBe(false);
    save.resolve({ id: "document-1" });
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  test("removes the modal on Cancel while uploading, without a React warning", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      uploadFile.mockImplementation(neverFinishingUpload);
      render(<ClosableModal />);
      fillValid();
      fireEvent.click(submitButton());
      await waitFor(() => expect(uploadFile).toHaveBeenCalled());

      await act(async () => cancelButton().click());

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(consoleError).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  test("aborts the upload when the page removes the modal", async () => {
    uploadFile.mockImplementation(neverFinishingUpload);
    const { unmount } = renderModal();
    fillValid();
    fireEvent.click(submitButton());
    await waitFor(() => expect(uploadFile).toHaveBeenCalled());

    await act(async () => unmount());

    expect(sentSignal().aborted).toBe(true);
    expect(createDocument).not.toHaveBeenCalled();
  });

  describe("with an upload that takes too long", () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    test("gives up after the timeout with the upload error, and the retry asks for a new link", async () => {
      uploadFile.mockImplementationOnce(neverFinishingUpload);
      const { onClose, onSaved } = renderModal();
      fillValid();
      fireEvent.click(submitButton());

      await passTime(UPLOAD_TIMEOUT_MS - 1);
      expect(screen.getByRole("button", { name: texts.uploading })).toBeDisabled();

      await passTime(1);
      expect(screen.getByRole("alert").textContent).toBe(texts.errors.uploadFailed);
      expect(createDocument).not.toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();

      getUploadUrl.mockResolvedValueOnce({ uploadUrl: UPLOAD_URL, key: SECOND_KEY });
      fireEvent.click(submitButton());

      await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
      expect(getUploadUrl).toHaveBeenCalledTimes(2);
      expect(createDocument.mock.calls[0][0].key).toBe(SECOND_KEY);
    });

    test("gives up after the timeout when the upload link never comes", async () => {
      getUploadUrl.mockReturnValueOnce(deferred().promise);
      renderModal();
      fillValid();
      fireEvent.click(submitButton());

      await passTime(UPLOAD_TIMEOUT_MS);

      expect(screen.getByRole("alert").textContent).toBe(texts.errors.uploadFailed);
      expect(submitButton()).toBeEnabled();
      expect(uploadFile).not.toHaveBeenCalled();
    });

    test("stops counting once the file is uploaded, however long the save takes", async () => {
      createDocument.mockReturnValue(deferred().promise);
      renderModal();
      fillValid();
      fireEvent.click(submitButton());
      await screen.findByRole("button", { name: texts.saving });

      await passTime(UPLOAD_TIMEOUT_MS);

      expect(sentSignal().aborted).toBe(false);
      expect(screen.getByRole("button", { name: texts.saving })).toBeDisabled();
      expect(screen.queryByRole("alert")).toBeNull();
    });
  });

  test("after a failed save, a retry saves again with the same key and does not upload again", async () => {
    createDocument.mockRejectedValueOnce(apiError(500));
    const { onSaved } = renderModal();
    const file = pdfFile();
    fillValid(file);

    fireEvent.click(submitButton());
    expect((await serverAlert()).textContent).toBe(texts.errors.saveFailed);

    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(getUploadUrl).toHaveBeenCalledTimes(1);
    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(createDocument).toHaveBeenCalledTimes(2);
    expect(createDocument.mock.calls[1][0]).toEqual(buildCreatePayload(VALID_VALUES(file), { key: KEY, file }));
  });

  test("choosing another file after a failed save uploads that file for a new key", async () => {
    createDocument.mockRejectedValueOnce(apiError(500));
    const { onSaved } = renderModal();
    fillValid();
    fireEvent.click(submitButton());
    await serverAlert();

    const otherFile = pdfFile("other.pdf");
    getUploadUrl.mockResolvedValueOnce({ uploadUrl: UPLOAD_URL, key: SECOND_KEY });
    chooseFile(otherFile);
    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(uploadFile).toHaveBeenLastCalledWith(UPLOAD_URL, otherFile, PDF_TYPE, WITH_SIGNAL);
    expect(createDocument).toHaveBeenLastCalledWith(
      buildCreatePayload(VALID_VALUES(otherFile), { key: SECOND_KEY, file: otherFile })
    );
  });

  test("a refused or expired upload link says so, and the retry asks for a new link", async () => {
    uploadFile.mockRejectedValueOnce(apiError(403, null));
    const { onSaved } = renderModal();
    fillValid();

    fireEvent.click(submitButton());
    expect((await serverAlert()).textContent).toBe(texts.errors.uploadExpired);
    expect(createDocument).not.toHaveBeenCalled();

    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(getUploadUrl).toHaveBeenCalledTimes(2);
    expect(uploadFile).toHaveBeenCalledTimes(2);
  });

  test.each([
    ["a failed upload", apiError(500, null)],
    ["a network failure", new TypeError("Failed to fetch")],
  ])("shows the generic upload error for %s", async (_label, error) => {
    uploadFile.mockRejectedValueOnce(error);
    renderModal();
    fillValid();

    fireEvent.click(submitButton());

    expect((await serverAlert()).textContent).toBe(texts.errors.uploadFailed);
    expect(screen.queryByText(/raw|Failed to fetch/)).toBeNull();
  });

  test("shows a refused upload link under the file field and focuses it", async () => {
    getUploadUrl.mockRejectedValueOnce(apiError(400, "A document can be at most 5 MB. Choose a smaller file."));
    renderModal();
    fillValid();

    fireEvent.click(submitButton());

    expect(await screen.findByText("A document can be at most 5 MB. Choose a smaller file.")).toBeTruthy();
    expect(field("file").getAttribute("aria-invalid")).toBe("true");
    expect(field("file")).toHaveFocus();
    expect(uploadFile).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a save refused with 400 shows the server's reason and keeps the key, so a retry only saves", async () => {
    createDocument.mockRejectedValueOnce(apiError(400, "A linked property or owner was not found."));
    const { onSaved } = renderModal();
    const file = pdfFile();
    fillValid(file);

    fireEvent.click(submitButton());
    expect((await serverAlert()).textContent).toBe("A linked property or owner was not found.");

    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(getUploadUrl).toHaveBeenCalledTimes(1);
    expect(uploadFile).toHaveBeenCalledTimes(1);
    expect(createDocument).toHaveBeenCalledTimes(2);
    expect(createDocument.mock.calls[1][0]).toEqual(buildCreatePayload(VALID_VALUES(file), { key: KEY, file }));
  });

  test("choosing the file again after a save refused with 400 uploads it again for a new key", async () => {
    createDocument.mockRejectedValueOnce(apiError(400, "The file was not found. Upload it again."));
    const { onSaved } = renderModal();
    const file = pdfFile();
    fillValid(file);
    fireEvent.click(submitButton());
    await serverAlert();

    getUploadUrl.mockResolvedValueOnce({ uploadUrl: UPLOAD_URL, key: SECOND_KEY });
    chooseFile(file);
    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(getUploadUrl).toHaveBeenCalledTimes(2);
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(createDocument).toHaveBeenLastCalledWith(buildCreatePayload(VALID_VALUES(file), { key: SECOND_KEY, file }));
  });

  test("picking the same file again in the file dialog after a 400 uploads it for a new key", async () => {
    createDocument.mockRejectedValueOnce(apiError(400, "The file was not found. Upload it again."));
    const { onSaved } = renderModal();
    const file = pdfFile();
    await userEvent.upload(field("file"), file);
    type("category", "insurance");
    expect(field("file").value).toContain(file.name);
    fireEvent.click(submitButton());
    await serverAlert();

    getUploadUrl.mockResolvedValueOnce({ uploadUrl: UPLOAD_URL, key: SECOND_KEY });
    await userEvent.upload(field("file"), file);
    fireEvent.click(submitButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(getUploadUrl).toHaveBeenCalledTimes(2);
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(createDocument.mock.calls[1][0].key).toBe(SECOND_KEY);
  });

  test("a click on the file input drops the chosen file, so a closed file dialog leaves nothing to send", async () => {
    renderModal();
    await userEvent.upload(field("file"), pdfFile());
    type("category", "insurance");
    expect(field("file").value).not.toBe("");

    fireEvent.click(field("file"));
    expect(field("file").value).toBe("");
    await act(async () => submitButton().click());

    expect(screen.getByText(texts.errors.required, { selector: "#host-documents-upload-file-error" })).toBeTruthy();
    expect(getUploadUrl).not.toHaveBeenCalled();
    expect(uploadFile).not.toHaveBeenCalled();
    expect(createDocument).not.toHaveBeenCalled();
  });

  test("a click on the file input clears the error of the file", () => {
    renderModal();
    fireEvent.click(submitButton());
    expect(field("file").getAttribute("aria-invalid")).toBe("true");

    fireEvent.click(field("file"));

    expect(field("file").getAttribute("aria-invalid")).toBe("false");
  });

  test("a click on the file input clears the refusal of the file", async () => {
    getUploadUrl.mockRejectedValueOnce(apiError(400, "A document can be at most 5 MB. Choose a smaller file."));
    renderModal();
    fillValid();
    fireEvent.click(submitButton());
    await screen.findByText("A document can be at most 5 MB. Choose a smaller file.");

    fireEvent.click(field("file"));

    expect(screen.queryByText("A document can be at most 5 MB. Choose a smaller file.")).toBeNull();
  });

  test("a save refused with 400 and no reason asks to upload again", async () => {
    createDocument.mockRejectedValueOnce(apiError(400, null));
    renderModal();
    fillValid();

    fireEvent.click(submitButton());

    expect((await serverAlert()).textContent).toBe(texts.errors.uploadAgain);
  });

  test.each([
    ["409 on save", createDocument, apiError(409), texts.errors.alreadySaved],
    ["401 on save", createDocument, apiError(401), t.errorSignedOut],
    ["403 on save", createDocument, apiError(403), t.errorForbidden],
    ["500 on save", createDocument, apiError(500), texts.errors.saveFailed],
    ["401 on the upload link", getUploadUrl, apiError(401), t.errorSignedOut],
    ["403 on the upload link", getUploadUrl, apiError(403), t.errorForbidden],
    ["500 on the upload link", getUploadUrl, apiError(500), texts.errors.uploadFailed],
  ])("shows the translated text for %s, never the raw message", async (_label, call, error, text) => {
    call.mockRejectedValueOnce(error);
    const { onSaved } = renderModal();
    fillValid();

    fireEvent.click(submitButton());

    expect((await serverAlert()).textContent).toBe(text);
    expect(screen.queryByText(/raw/)).toBeNull();
    expect(onSaved).not.toHaveBeenCalled();
    expect(submitButton()).toBeEnabled();
  });
});
