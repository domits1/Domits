import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageContext } from "../../../../context/LanguageContext";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import { DocumentApiError, getViewUrl, listDocuments } from "../services/documentService";
import { listOwners } from "../../hostowners/services/ownerService";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { DAY_MS, todayUtc } from "../../hostowners/utils/utcDate";
import { utcDateFormatter } from "../../hostowners/components/SetSharesModal";
import { DOCUMENT_DISPOSITIONS } from "../utils/documentConstants";
import HostDocuments from "./HostDocuments";

jest.mock("aws-amplify", () => ({
  Auth: {
    currentAuthenticatedUser: jest.fn(),
    currentSession: jest.fn(),
  },
}));

jest.mock("../services/documentService", () => {
  const actual = jest.requireActual("../services/documentService");
  return { DocumentApiError: actual.DocumentApiError, getViewUrl: jest.fn(), listDocuments: jest.fn() };
});

jest.mock("../../hostowners/services/ownerService", () => ({ listOwners: jest.fn() }));

jest.mock("../../services/hostTaskPropertyService", () => ({ fetchHostPropertySelectOptions: jest.fn() }));

jest.mock("../../hostowners/components/SetSharesModal", () => ({ utcDateFormatter: jest.fn() }));

const { utcDateFormatter: actualUtcDateFormatter } = jest.requireActual("../../hostowners/components/SetSharesModal");

const t = en.hostDocuments;

const TODAY = todayUtc(Date.now());
const ANNA = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const VILLA = "property-villa";

const OWNERS = [{ id: ANNA, first_name: "Anna", last_name: "de Vries" }];
const PROPERTY_OPTIONS = [{ value: VILLA, title: "Villa Kalimaya", label: "Villa Kalimaya - Bali" }];

const documentWith = (overrides) => ({
  category: "other_documents",
  expiration_date: null,
  current_version: { version_number: 1, created_at: TODAY - 5 * DAY_MS, file_name: "file.pdf" },
  links: [],
  ...overrides,
});

const LEASE = documentWith({
  id: "lease",
  title: "Lease 2026",
  category: "agreements_contracts",
  expiration_date: TODAY + 10 * DAY_MS,
  links: [
    { entity_type: "owner", entity_id: ANNA },
    { entity_type: "property", entity_id: VILLA },
  ],
});
const POLICY = documentWith({
  id: "policy",
  title: "Fire insurance",
  category: "insurance",
  expiration_date: TODAY - DAY_MS,
});
const NOTES = documentWith({ id: "notes", title: "House notes" });

const DOCUMENTS = [LEASE, POLICY, NOTES];
const POLICY_VIEW_URL = "https://documents-bucket.s3.eu-north-1.amazonaws.com/policy.pdf";

const apiError = (status) =>
  new DocumentApiError("raw server message", { status, serverMessage: "raw server message" });

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const renderPage = (language = "en") =>
  render(
    <LanguageContext.Provider value={{ language, setLanguage: jest.fn() }}>
      <HostDocuments />
    </LanguageContext.Provider>
  );

const cardTitles = () => screen.queryAllByRole("article").map((card) => within(card).getByRole("heading").textContent);

const renderLoaded = async () => {
  renderPage();
  await screen.findByRole("tablist");
};

beforeEach(() => {
  listDocuments.mockResolvedValue(DOCUMENTS);
  listOwners.mockResolvedValue(OWNERS);
  fetchHostPropertySelectOptions.mockResolvedValue(PROPERTY_OPTIONS);
  utcDateFormatter.mockImplementation(actualUtcDateFormatter);
});

describe("HostDocuments", () => {
  test("shows the loader while the documents load", async () => {
    const pending = deferred();
    listDocuments.mockReturnValue(pending.promise);

    renderPage();

    expect(screen.getByRole("status").textContent).toContain(t.loading);
    pending.resolve([]);
    await screen.findByText(t.empty);
    expect(screen.queryByRole("status")).toBeNull();
  });

  test("loads the documents, owners and properties once and shows a card per document", async () => {
    await renderLoaded();

    expect(screen.getByRole("heading", { level: 2, name: t.title })).toBeTruthy();
    expect(cardTitles()).toEqual(["Lease 2026", "Fire insurance", "House notes"]);
    expect(screen.getByText("Anna de Vries · Villa Kalimaya")).toBeTruthy();
    expect(listDocuments).toHaveBeenCalledTimes(1);
    expect(listDocuments).toHaveBeenCalledWith();
    expect(listOwners).toHaveBeenCalledTimes(1);
    expect(fetchHostPropertySelectOptions).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(t.lookupWarning)).toBeNull();
  });

  test("shows the empty state, without filters, when the host has no documents", async () => {
    listDocuments.mockResolvedValue([]);

    renderPage();

    expect(await screen.findByText(t.empty)).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  test("counts the documents per tab and shows only the documents of the open tab", async () => {
    await renderLoaded();

    expect(screen.getByRole("tab", { name: "All 3" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(
      screen.getByRole("tab", { selected: true }).id
    );

    fireEvent.click(screen.getByRole("tab", { name: "Expired 1" }));
    expect(cardTitles()).toEqual(["Fire insurance"]);

    fireEvent.click(screen.getByRole("tab", { name: "Expiring soon 1" }));
    expect(cardTitles()).toEqual(["Lease 2026"]);

    fireEvent.click(screen.getByRole("tab", { name: "Active 1" }));
    expect(cardTitles()).toEqual(["House notes"]);
  });

  test("narrows the cards and the counts by search and filters", async () => {
    await renderLoaded();

    fireEvent.change(screen.getByRole("combobox", { name: t.ownerFilter }), { target: { value: ANNA } });
    expect(cardTitles()).toEqual(["Lease 2026"]);
    expect(screen.getByRole("tab", { name: "All 1" })).toBeTruthy();

    fireEvent.change(screen.getByRole("combobox", { name: t.ownerFilter }), { target: { value: "" } });
    fireEvent.change(screen.getByRole("searchbox", { name: t.searchLabel }), { target: { value: "fire" } });
    expect(cardTitles()).toEqual(["Fire insurance"]);
  });

  test("shows no results with a way to clear the filters", async () => {
    await renderLoaded();

    fireEvent.change(screen.getByRole("combobox", { name: t.categoryFilter }), { target: { value: "tax_legal" } });

    expect(cardTitles()).toEqual([]);
    expect(screen.getByText(t.noResults)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: t.clearFilters }));

    expect(cardTitles()).toHaveLength(3);
    expect(screen.getByRole("combobox", { name: t.categoryFilter }).value).toBe("");
  });

  test("still shows the documents, with unknown owners and a warning, when the owners fail", async () => {
    listOwners.mockRejectedValue(new Error("owners down"));

    await renderLoaded();

    expect(cardTitles()).toHaveLength(3);
    expect(screen.getByText("Unknown owner · Villa Kalimaya")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(t.lookupWarning);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("still shows the documents, with unknown properties and a warning, when the properties fail", async () => {
    fetchHostPropertySelectOptions.mockRejectedValue(new Error("listings down"));

    await renderLoaded();

    expect(screen.getByText("Anna de Vries · Unknown property")).toBeTruthy();
    expect(screen.getByText(t.lookupWarning)).toBeTruthy();
  });

  test("shows the warning when the owners come back unreadable", async () => {
    listOwners.mockResolvedValue({ owners: OWNERS });

    await renderLoaded();

    expect(screen.getByText(t.lookupWarning)).toBeTruthy();
  });

  test.each([
    ["401", apiError(401), t.errorSignedOut],
    ["403", apiError(403), t.errorForbidden],
    ["500", apiError(500), t.errorGeneric],
    ["a missing API URL", new Error("REACT_APP_DOCUMENTS_API_URL is not set."), t.errorGeneric],
  ])("shows the translated error for %s, never the raw message", async (_label, error, text) => {
    listDocuments.mockRejectedValue(error);

    renderPage();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(text);
    expect(screen.queryByText(/raw server message|REACT_APP_/)).toBeNull();
    expect(screen.queryByRole("article")).toBeNull();
  });

  test.each([
    ["401", apiError(401)],
    ["403", apiError(403)],
  ])("offers no Retry after a %s", async (_label, error) => {
    listDocuments.mockRejectedValue(error);

    renderPage();

    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: t.retry })).toBeNull();
  });

  test("loads everything again on Retry", async () => {
    listDocuments.mockRejectedValueOnce(apiError(500));

    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: t.retry }));

    await waitFor(() => expect(cardTitles()).toHaveLength(3));
    expect(listDocuments).toHaveBeenCalledTimes(2);
    expect(listOwners).toHaveBeenCalledTimes(2);
  });

  test("builds the date formatter once for the language, not per card or per filter change", async () => {
    await renderLoaded();

    fireEvent.change(screen.getByRole("searchbox", { name: t.searchLabel }), { target: { value: "lease" } });
    fireEvent.click(screen.getByRole("tab", { name: "All 1" }));

    expect(utcDateFormatter).toHaveBeenCalledTimes(1);
    expect(utcDateFormatter).toHaveBeenCalledWith("en");
  });

  test("uses the texts of the selected language", async () => {
    renderPage("nl");

    expect(await screen.findByRole("tablist", { name: nl.hostDocuments.tabsLabel })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: nl.hostDocuments.title })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Verloopt binnenkort 1" })).toBeTruthy();
    expect(screen.getAllByText(/^Geüpload op .+ · v1$/)).toHaveLength(3);
  });

  test("Download on one card asks for that document's link and leaves the other cards idle", async () => {
    const originalLocation = window.location;
    delete window.location;
    window.location = { assign: jest.fn() };
    const pending = deferred();
    getViewUrl.mockReturnValue(pending.promise);
    try {
      await renderLoaded();

      fireEvent.click(screen.getByRole("button", { name: "Download Fire insurance" }));

      expect(getViewUrl).toHaveBeenCalledTimes(1);
      expect(getViewUrl).toHaveBeenCalledWith(POLICY.id, DOCUMENT_DISPOSITIONS.ATTACHMENT);
      expect(screen.getByRole("button", { name: "Download Fire insurance" })).toHaveTextContent(t.downloading);
      expect(screen.getByRole("button", { name: "Download Lease 2026" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "Open House notes" })).toBeEnabled();

      pending.resolve(POLICY_VIEW_URL);
      await waitFor(() => expect(window.location.assign).toHaveBeenCalledWith(POLICY_VIEW_URL));
    } finally {
      window.location = originalLocation;
    }
  });
});
