import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import en from "../../../../content/en.json";
import { DOCUMENT_CATEGORIES } from "../utils/documentConstants";
import DocumentFilters, { DOCUMENT_TAB_PANEL_ID } from "./DocumentFilters";

const t = en.hostDocuments;

const FILTERS = { search: "", category: "", ownerId: "", propertyId: "", tab: "all" };
const COUNTS = { all: 4, active: 2, expiringSoon: 1, expired: 1 };
const OWNERS = [
  { id: "owner-anna", first_name: "Anna", last_name: "de Vries" },
  { id: "owner-bram", first_name: "Bram", last_name: "Jansen" },
];
const PROPERTY_OPTIONS = [
  { value: "property-villa", title: "Villa Kalimaya", label: "Villa Kalimaya - Bali" },
  { value: "property-loft", title: "", label: "" },
];

const renderFilters = (filters = FILTERS) => {
  const onChange = jest.fn();
  render(
    <DocumentFilters
      filters={filters}
      counts={COUNTS}
      owners={OWNERS}
      propertyOptions={PROPERTY_OPTIONS}
      t={t}
      onChange={onChange}
    />
  );
  return onChange;
};

const optionTexts = (name) =>
  within(screen.getByRole("combobox", { name }))
    .getAllByRole("option")
    .map((option) => option.textContent);

describe("DocumentFilters", () => {
  test("offers every category, by its label and in order, after All categories", () => {
    renderFilters();

    expect(optionTexts(t.categoryFilter)).toEqual([
      t.allCategories,
      ...DOCUMENT_CATEGORIES.map((category) => t.categories[category]),
    ]);
  });

  test("offers the loaded owners by name and the loaded properties by title", () => {
    renderFilters();

    expect(optionTexts(t.ownerFilter)).toEqual([t.allOwners, "Anna de Vries", "Bram Jansen"]);
    expect(optionTexts(t.propertyFilter)).toEqual([t.allProperties, "Villa Kalimaya", t.unknownProperty]);
  });

  test.each([
    [t.categoryFilter, "insurance", "category"],
    [t.ownerFilter, "owner-bram", "ownerId"],
    [t.propertyFilter, "property-villa", "propertyId"],
  ])("reports a choice in %s", (name, value, field) => {
    const onChange = renderFilters();

    fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });

    expect(onChange).toHaveBeenCalledWith(field, value);
  });

  test("reports the search text", () => {
    const onChange = renderFilters();

    fireEvent.change(screen.getByRole("searchbox", { name: t.searchLabel }), { target: { value: "lease" } });

    expect(onChange).toHaveBeenCalledWith("search", "lease");
  });

  test("shows the selected values", () => {
    renderFilters({ ...FILTERS, search: "lease", category: "insurance", ownerId: "owner-anna" });

    expect(screen.getByRole("searchbox").value).toBe("lease");
    expect(screen.getByRole("combobox", { name: t.categoryFilter }).value).toBe("insurance");
    expect(screen.getByRole("combobox", { name: t.ownerFilter }).value).toBe("owner-anna");
  });

  test("shows the four tabs with their counts and marks the open one", () => {
    renderFilters({ ...FILTERS, tab: "expiringSoon" });

    const tabs = within(screen.getByRole("tablist", { name: t.tabsLabel })).getAllByRole("tab");
    expect(tabs.map((tab) => tab.textContent)).toEqual(["All 4", "Active 2", "Expiring soon 1", "Expired 1"]);
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["false", "false", "true", "false"]);
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([-1, -1, 0, -1]);
    expect(tabs.every((tab) => tab.getAttribute("aria-controls") === DOCUMENT_TAB_PANEL_ID)).toBe(true);
  });

  test("reports a clicked tab", () => {
    const onChange = renderFilters();

    fireEvent.click(screen.getByRole("tab", { name: "Expired 1" }));

    expect(onChange).toHaveBeenCalledWith("tab", "expired");
  });

  test.each([
    ["ArrowRight", "all", "active"],
    ["ArrowLeft", "active", "all"],
    ["ArrowLeft", "all", "expired"],
    ["ArrowRight", "expired", "all"],
  ])("%s from %s selects %s", (key, from, to) => {
    const onChange = renderFilters({ ...FILTERS, tab: from });

    fireEvent.keyDown(screen.getByRole("tab", { selected: true }), { key });

    expect(onChange).toHaveBeenCalledWith("tab", to);
  });

  test("ignores other keys on the tabs", () => {
    const onChange = renderFilters();

    fireEvent.keyDown(screen.getByRole("tab", { selected: true }), { key: "Enter" });

    expect(onChange).not.toHaveBeenCalled();
  });
});
