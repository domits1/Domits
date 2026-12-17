import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import en from "../../../../content/en.json";
import { DocumentApiError, getViewUrl } from "../services/documentService";
import { DOCUMENT_DISPOSITIONS } from "../utils/documentConstants";
import DocumentFileActions from "./DocumentFileActions";

jest.mock("../services/documentService", () => {
  const actual = jest.requireActual("../services/documentService");
  return { DocumentApiError: actual.DocumentApiError, getViewUrl: jest.fn() };
});

const t = en.hostDocuments;

const DOCUMENT_ID = "5b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e";
const TITLE = "Lease 2026";
const VIEW_URL = "https://documents-bucket.s3.eu-north-1.amazonaws.com/lease.pdf?X-Amz-Expires=300";

const apiError = (status) =>
  new DocumentApiError("raw server message", { status, serverMessage: "raw server message" });

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const newTab = () => ({ opener: {}, location: { replace: jest.fn() }, close: jest.fn() });

const openButton = () => screen.getByRole("button", { name: `Open ${TITLE}` });
const downloadButton = () => screen.getByRole("button", { name: `Download ${TITLE}` });

const renderActions = () => render(<DocumentFileActions documentId={DOCUMENT_ID} title={TITLE} t={t} />);

let originalOpen;
let originalLocation;

beforeEach(() => {
  originalOpen = window.open;
  originalLocation = window.location;
  window.open = jest.fn();
  delete window.location;
  window.location = { assign: jest.fn() };
  getViewUrl.mockResolvedValue(VIEW_URL);
});

afterEach(() => {
  window.open = originalOpen;
  window.location = originalLocation;
});

describe("DocumentFileActions", () => {
  test("shows Open and Download, named after the document", () => {
    renderActions();

    expect(openButton()).toHaveTextContent(t.open);
    expect(downloadButton()).toHaveTextContent(t.download);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("Download asks for an attachment link and sends the browser to it", async () => {
    renderActions();

    fireEvent.click(downloadButton());

    await waitFor(() => expect(window.location.assign).toHaveBeenCalledWith(VIEW_URL));
    expect(getViewUrl).toHaveBeenCalledWith(DOCUMENT_ID, DOCUMENT_DISPOSITIONS.ATTACHMENT);
    expect(window.open).not.toHaveBeenCalled();
  });

  test("Open opens the tab before asking for the link, cuts the opener and loads the inline link in it", async () => {
    const tab = newTab();
    window.open.mockReturnValue(tab);
    renderActions();

    fireEvent.click(openButton());

    expect(window.open).toHaveBeenCalledWith("", "_blank");
    expect(tab.opener).toBeNull();
    await waitFor(() => expect(tab.location.replace).toHaveBeenCalledWith(VIEW_URL));
    expect(getViewUrl).toHaveBeenCalledWith(DOCUMENT_ID, DOCUMENT_DISPOSITIONS.INLINE);
    expect(window.open.mock.invocationCallOrder[0]).toBeLessThan(getViewUrl.mock.invocationCallOrder[0]);
    expect(tab.close).not.toHaveBeenCalled();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  test("says the browser blocked the tab and asks for no link when the tab could not open", () => {
    window.open.mockReturnValue(null);
    renderActions();

    fireEvent.click(openButton());

    expect(screen.getByRole("alert")).toHaveTextContent(t.popupBlocked);
    expect(getViewUrl).not.toHaveBeenCalled();
    expect(openButton()).toBeEnabled();
  });

  test("closes the tab and shows the error when the link cannot be had", async () => {
    const tab = newTab();
    window.open.mockReturnValue(tab);
    getViewUrl.mockRejectedValue(apiError(500));
    renderActions();

    fireEvent.click(openButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(t.fileError);
    expect(tab.close).toHaveBeenCalledTimes(1);
    expect(tab.location.replace).not.toHaveBeenCalled();
  });

  test.each([
    [404, t.fileNotFound],
    [401, t.errorSignedOut],
    [403, t.errorForbidden],
    [500, t.fileError],
  ])("shows the text for a %s, never the server message", async (status, text) => {
    getViewUrl.mockRejectedValue(apiError(status));
    renderActions();

    fireEvent.click(downloadButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByText("raw server message")).toBeNull();
    expect(window.location.assign).not.toHaveBeenCalled();
  });

  test("disables both buttons and names the running action while a download link loads", async () => {
    const pending = deferred();
    getViewUrl.mockReturnValue(pending.promise);
    renderActions();

    fireEvent.click(downloadButton());

    expect(downloadButton()).toHaveTextContent(t.downloading);
    expect(downloadButton()).toBeDisabled();
    expect(openButton()).toBeDisabled();
    expect(openButton()).toHaveTextContent(t.open);

    pending.resolve(VIEW_URL);
    await waitFor(() => expect(downloadButton()).toBeEnabled());
    expect(downloadButton()).toHaveTextContent(t.download);
    expect(openButton()).toBeEnabled();
  });

  test("disables both buttons and names the running action while an open link loads", async () => {
    const pending = deferred();
    window.open.mockReturnValue(newTab());
    getViewUrl.mockReturnValue(pending.promise);
    renderActions();

    fireEvent.click(openButton());

    expect(openButton()).toHaveTextContent(t.opening);
    expect(openButton()).toBeDisabled();
    expect(downloadButton()).toBeDisabled();

    pending.resolve(VIEW_URL);
    await waitFor(() => expect(openButton()).toBeEnabled());
    expect(openButton()).toHaveTextContent(t.open);
  });

  test("clears the error when the next action starts", async () => {
    getViewUrl.mockRejectedValueOnce(apiError(500));
    renderActions();

    fireEvent.click(downloadButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(t.fileError);

    const pending = deferred();
    getViewUrl.mockReturnValueOnce(pending.promise);
    fireEvent.click(downloadButton());

    expect(screen.queryByRole("alert")).toBeNull();
    pending.resolve(VIEW_URL);
    await waitFor(() => expect(window.location.assign).toHaveBeenCalledWith(VIEW_URL));
  });
});
