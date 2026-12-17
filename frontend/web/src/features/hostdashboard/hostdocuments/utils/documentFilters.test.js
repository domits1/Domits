import { buildNameLookups, countDocumentsByTab, filterDocuments, linkSummaryOf } from "./documentFilters";
import { DAY_MS } from "../../hostowners/utils/utcDate";

const NOW = Date.UTC(2026, 11, 3, 12);
const TODAY = Date.UTC(2026, 11, 3);
const ANNA = "9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b6a";
const BRAM = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const VILLA = "property-villa";
const LOFT = "property-loft";

const ownerLink = (id) => ({ entity_type: "owner", entity_id: id });
const propertyLink = (id) => ({ entity_type: "property", entity_id: id });

const documentWith = (overrides) => ({
  id: "document",
  title: "Document",
  category: "other_documents",
  expiration_date: null,
  current_version: { file_name: "document.pdf" },
  links: [],
  ...overrides,
});

const LEASE = documentWith({
  id: "lease",
  title: "Lease 2026",
  category: "agreements_contracts",
  expiration_date: TODAY + 10 * DAY_MS,
  current_version: { file_name: "lease-signed.pdf" },
  links: [ownerLink(ANNA), propertyLink(VILLA)],
});
const POLICY = documentWith({
  id: "policy",
  title: "Fire insurance",
  category: "insurance",
  expiration_date: TODAY - DAY_MS,
  current_version: { file_name: "policy.pdf" },
  links: [ownerLink(BRAM), propertyLink(LOFT)],
});
const PERMIT = documentWith({
  id: "permit",
  title: "Rental permit",
  category: "compliance_safety",
  expiration_date: TODAY + 90 * DAY_MS,
  current_version: { file_name: "permit.png" },
  links: [propertyLink(VILLA)],
});
const NOTES = documentWith({ id: "notes", title: "House notes", current_version: null });

const DOCUMENTS = [LEASE, POLICY, PERMIT, NOTES];

const LOOKUPS = buildNameLookups({
  owners: [
    { id: ANNA, first_name: "Anna", last_name: "de Vries" },
    { id: BRAM, first_name: "Bram", last_name: "Jansen" },
  ],
  propertyOptions: [
    { value: VILLA, title: "Villa Kalimaya", label: "Villa Kalimaya - Bali, Indonesia" },
    { value: LOFT, title: "Canal Loft", label: "Canal Loft - Amsterdam, Netherlands" },
  ],
});

const idsOf = (documents) => documents.map((document) => document.id);
const filtered = (filters) => idsOf(filterDocuments(DOCUMENTS, filters, LOOKUPS, NOW));

describe("buildNameLookups", () => {
  test("maps owner ids to full names and property ids to titles", () => {
    expect(LOOKUPS.ownerNames.get(ANNA)).toBe("Anna de Vries");
    expect(LOOKUPS.propertyTitles.get(LOFT)).toBe("Canal Loft");
  });

  test("gives empty lookups without owners or properties", () => {
    const lookups = buildNameLookups();

    expect(lookups.ownerNames.size).toBe(0);
    expect(lookups.propertyTitles.size).toBe(0);
  });
});

describe("filterDocuments", () => {
  test("keeps every document, in order, without filters", () => {
    expect(filtered({})).toEqual(["lease", "policy", "permit", "notes"]);
  });

  test.each([
    ["the title", "permit", ["permit"]],
    ["the file name", "SIGNED", ["lease"]],
    ["an owner name", "jansen", ["policy"]],
    ["a property title", "villa kalimaya", ["lease", "permit"]],
    ["surrounding spaces", "  fire ", ["policy"]],
    ["nothing", "brochure", []],
  ])("searches %s", (_label, search, expected) => {
    expect(filtered({ search })).toEqual(expected);
  });

  test("does not search the location in a property label", () => {
    expect(filtered({ search: "bali" })).toEqual([]);
  });

  test("searches a document without a current version by its title", () => {
    expect(filtered({ search: "house" })).toEqual(["notes"]);
  });

  test("filters on the category", () => {
    expect(filtered({ category: "insurance" })).toEqual(["policy"]);
  });

  test("filters on a linked owner", () => {
    expect(filtered({ ownerId: ANNA })).toEqual(["lease"]);
  });

  test("filters on a linked property", () => {
    expect(filtered({ propertyId: VILLA })).toEqual(["lease", "permit"]);
  });

  test("combines every filter", () => {
    expect(filtered({ search: "lease", category: "agreements_contracts", ownerId: ANNA, propertyId: VILLA })).toEqual([
      "lease",
    ]);
    expect(filtered({ ownerId: BRAM, propertyId: VILLA })).toEqual([]);
  });

  test.each([
    ["all", ["lease", "policy", "permit", "notes"]],
    ["active", ["permit", "notes"]],
    ["expiringSoon", ["lease"]],
    ["expired", ["policy"]],
  ])("keeps the documents of the tab %s", (tab, expected) => {
    expect(filtered({ tab })).toEqual(expected);
  });

  test("treats empty selections as no filter", () => {
    expect(filtered({ search: "", category: "", ownerId: "", propertyId: "", tab: "" })).toHaveLength(4);
  });
});

describe("countDocumentsByTab", () => {
  test("counts each document under all and under exactly one status", () => {
    expect(countDocumentsByTab(DOCUMENTS, {}, LOOKUPS, NOW)).toEqual({
      all: 4,
      active: 2,
      expiringSoon: 1,
      expired: 1,
    });
  });

  test("counts only the documents that match the other filters, whatever tab is open", () => {
    expect(countDocumentsByTab(DOCUMENTS, { propertyId: VILLA, tab: "expired" }, LOOKUPS, NOW)).toEqual({
      all: 2,
      active: 1,
      expiringSoon: 1,
      expired: 0,
    });
  });

  test("counts zero for every tab without documents", () => {
    expect(countDocumentsByTab([], {}, LOOKUPS, NOW)).toEqual({ all: 0, active: 0, expiringSoon: 0, expired: 0 });
  });
});

describe("linkSummaryOf", () => {
  test("shows the first owner and the first property with their names", () => {
    expect(linkSummaryOf(LEASE, LOOKUPS)).toEqual({
      isLinked: true,
      ownerId: ANNA,
      ownerName: "Anna de Vries",
      propertyId: VILLA,
      propertyTitle: "Villa Kalimaya",
      moreCount: 0,
    });
  });

  test("counts the links that are not shown", () => {
    const document = documentWith({
      links: [propertyLink(LOFT), ownerLink(BRAM), ownerLink(ANNA), propertyLink(VILLA), propertyLink("property-3")],
    });

    expect(linkSummaryOf(document, LOOKUPS)).toMatchObject({
      ownerName: "Bram Jansen",
      propertyTitle: "Canal Loft",
      moreCount: 3,
    });
  });

  test("shows only a property when no owner is linked", () => {
    expect(linkSummaryOf(PERMIT, LOOKUPS)).toEqual({
      isLinked: true,
      ownerId: null,
      ownerName: null,
      propertyId: VILLA,
      propertyTitle: "Villa Kalimaya",
      moreCount: 0,
    });
  });

  test("counts further owners as more when no property is linked", () => {
    const document = documentWith({ links: [ownerLink(ANNA), ownerLink(BRAM)] });

    expect(linkSummaryOf(document, LOOKUPS)).toMatchObject({
      ownerName: "Anna de Vries",
      propertyId: null,
      moreCount: 1,
    });
  });

  test("marks a document without links as not linked", () => {
    expect(linkSummaryOf(NOTES, LOOKUPS)).toEqual({
      isLinked: false,
      ownerId: null,
      ownerName: null,
      propertyId: null,
      propertyTitle: null,
      moreCount: 0,
    });
  });

  test("keeps the id with a null name when the owner or property is not known", () => {
    const document = documentWith({ links: [ownerLink("owner-gone"), propertyLink("property-gone")] });

    expect(linkSummaryOf(document, LOOKUPS)).toMatchObject({
      isLinked: true,
      ownerId: "owner-gone",
      ownerName: null,
      propertyId: "property-gone",
      propertyTitle: null,
    });
  });
});
