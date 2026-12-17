import React from "react";
import { render, screen, within } from "@testing-library/react";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import { utcDateFormatter } from "../../hostowners/components/SetSharesModal";
import { DOCUMENT_VIEWS } from "../utils/documentConstants";
import { buildNameLookups } from "../utils/documentFilters";
import DocumentCard from "./DocumentCard";

const TODAY = Date.UTC(2026, 11, 3);
const NOW = TODAY + 12 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ANNA = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const BRAM = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const VILLA = "property-villa";
const LOFT = "property-loft";

const LOOKUPS = buildNameLookups({
  owners: [
    { id: ANNA, first_name: "Anna", last_name: "de Vries" },
    { id: BRAM, first_name: "Bram", last_name: "Jansen" },
  ],
  propertyOptions: [
    { value: VILLA, title: "Villa Kalimaya", label: "Villa Kalimaya - Bali" },
    { value: LOFT, title: "Canal Loft", label: "Canal Loft - Amsterdam" },
  ],
});

const EMPTY_LOOKUPS = buildNameLookups();

const ownerLink = (id) => ({ entity_type: "owner", entity_id: id });
const propertyLink = (id) => ({ entity_type: "property", entity_id: id });

const documentWith = (overrides = {}) => ({
  id: "document-1",
  title: "Lease 2026",
  category: "agreements_contracts",
  expiration_date: null,
  current_version: { version_number: 2, created_at: Date.UTC(2026, 11, 1, 9), file_name: "lease.pdf" },
  links: [ownerLink(ANNA), propertyLink(VILLA)],
  ...overrides,
});

const renderCard = (document, { lookups = LOOKUPS, language = "en", view = DOCUMENT_VIEWS.ACTIVE } = {}) => {
  const t = { en, nl }[language].hostDocuments;
  render(
    <DocumentCard
      document={document}
      lookups={lookups}
      t={t}
      formatDate={utcDateFormatter(language)}
      now={NOW}
      view={view}
      onRemoved={jest.fn()}
    />
  );
  return within(screen.getByRole("article", { name: document.title }));
};

describe("DocumentCard", () => {
  test("shows the title, category, links, status, upload date and version", () => {
    const card = renderCard(documentWith());

    expect(card.getByRole("heading", { name: "Lease 2026" })).toBeTruthy();
    expect(card.getByText("Agreements & Contracts")).toBeTruthy();
    expect(card.getByText("Anna de Vries · Villa Kalimaya")).toBeTruthy();
    expect(card.getByText("Active")).toBeTruthy();
    expect(card.getByText("Uploaded December 1, 2026 · v2")).toBeTruthy();
  });

  test.each([
    ["expired", TODAY - DAY_MS, "Expired"],
    ["active, 10 days ahead,", TODAY + 10 * DAY_MS, "Active"],
    ["active", TODAY + 90 * DAY_MS, "Active"],
  ])("shows the %s status from the expiration date", (_label, expirationDate, text) => {
    const card = renderCard(documentWith({ expiration_date: expirationDate }));

    expect(card.getByText(text)).toBeTruthy();
  });

  test("shows Not linked for a document without links", () => {
    const card = renderCard(documentWith({ links: [] }));

    expect(card.getByText("Not linked")).toBeTruthy();
  });

  test("counts the links beyond the first owner and the first property", () => {
    const card = renderCard(
      documentWith({ links: [ownerLink(ANNA), ownerLink(BRAM), propertyLink(VILLA), propertyLink(LOFT)] })
    );

    expect(card.getByText("Anna de Vries · Villa Kalimaya +2 more")).toBeTruthy();
  });

  test("shows only the property when no owner is linked", () => {
    const card = renderCard(documentWith({ links: [propertyLink(LOFT)] }));

    expect(card.getByText("Canal Loft")).toBeTruthy();
  });

  test("names an owner or property it cannot look up as unknown", () => {
    const card = renderCard(documentWith(), { lookups: EMPTY_LOOKUPS });

    expect(card.getByText("Unknown owner · Unknown property")).toBeTruthy();
  });

  describe("with blank names", () => {
    const lookupsWith = ({ owner = { first_name: "Anna", last_name: "de Vries" }, propertyTitle = "Villa Kalimaya" }) =>
      buildNameLookups({
        owners: [{ id: ANNA, ...owner }],
        propertyOptions: [{ value: VILLA, title: propertyTitle, label: "" }],
      });

    const expectNoDanglingSeparator = (card) => {
      expect(card.queryByText(/(^\s*·)|(·\s*$)/)).toBeNull();
    };

    test.each([
      ["empty", ""],
      ["only whitespace", "   "],
    ])("shows Unknown property for a property title that is %s", (_label, propertyTitle) => {
      const card = renderCard(documentWith(), { lookups: lookupsWith({ propertyTitle }) });

      expect(card.getByText("Anna de Vries · Unknown property")).toBeTruthy();
      expectNoDanglingSeparator(card);
    });

    test.each([
      ["empty", { first_name: "", last_name: "" }],
      ["missing", { first_name: null, last_name: null }],
      ["only whitespace", { first_name: "  ", last_name: "" }],
    ])("shows Unknown owner for an owner whose first and last name are %s", (_label, owner) => {
      const card = renderCard(documentWith(), { lookups: lookupsWith({ owner }) });

      expect(card.getByText("Unknown owner · Villa Kalimaya")).toBeTruthy();
      expectNoDanglingSeparator(card);
    });

    test("shows Unknown property alone when the only link has a blank title", () => {
      const card = renderCard(documentWith({ links: [propertyLink(VILLA)] }), {
        lookups: lookupsWith({ propertyTitle: " " }),
      });

      expect(card.getByText("Unknown property")).toBeTruthy();
      expectNoDanglingSeparator(card);
    });
  });

  test("shows an unknown category as such", () => {
    const card = renderCard(documentWith({ category: "brochures" }));

    expect(card.getByText("Unknown category")).toBeTruthy();
  });

  test("leaves out the upload date and version without a current version", () => {
    const card = renderCard(documentWith({ current_version: null }));

    expect(card.queryByText(/Uploaded|v\d/)).toBeNull();
  });

  test("offers Open and Download for a document with a current version", () => {
    renderCard(documentWith());

    expect(screen.getByRole("button", { name: "Open Lease 2026" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Download Lease 2026" })).toBeTruthy();
    expect(screen.queryByText(en.hostDocuments.noFile)).toBeNull();
  });

  test("says no file is uploaded, without Open or Download, for a document without a current version", () => {
    renderCard(documentWith({ current_version: null }));

    expect(screen.getByText(en.hostDocuments.noFile)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Lease 2026" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Download Lease 2026" })).toBeNull();
  });

  test.each([
    [DOCUMENT_VIEWS.ACTIVE, ["Archive Lease 2026", "Delete Lease 2026"]],
    [DOCUMENT_VIEWS.ARCHIVED, ["Restore Lease 2026", "Delete Lease 2026"]],
  ])("offers the manage actions of the %s view, also without a file", (view, names) => {
    renderCard(documentWith({ current_version: null }), { view });

    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(names);
  });

  test("formats the upload date with the formatter it is given", () => {
    const formatDate = jest.fn(() => "the first of December");
    render(
      <DocumentCard
        document={documentWith()}
        lookups={LOOKUPS}
        t={en.hostDocuments}
        formatDate={formatDate}
        now={NOW}
        view={DOCUMENT_VIEWS.ACTIVE}
        onRemoved={jest.fn()}
      />
    );

    expect(screen.getByText("Uploaded the first of December · v2")).toBeTruthy();
    expect(formatDate).toHaveBeenCalledWith(Date.UTC(2026, 11, 1, 9));
  });

  test("uses the texts and date format of the language", () => {
    const card = renderCard(documentWith({ links: [], expiration_date: TODAY - DAY_MS }), { language: "nl" });

    expect(card.getByText("Overeenkomsten & contracten")).toBeTruthy();
    expect(card.getByText("Verlopen")).toBeTruthy();
    expect(card.getByText("Niet gekoppeld")).toBeTruthy();
    expect(card.getByText("Geüpload op 1 december 2026 · v2")).toBeTruthy();
  });
});
