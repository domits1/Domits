import React from "react";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { LanguageContext } from "../../../../context/LanguageContext";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import OwnerManagementLayout from "./OwnerManagementLayout";

const renderAt = (pathname, language = "en") =>
  render(
    <LanguageContext.Provider value={{ language, setLanguage: jest.fn() }}>
      <MemoryRouter initialEntries={[pathname]}>
        <Routes>
          <Route path="/owners" element={<OwnerManagementLayout />}>
            <Route index element={<div>Owners page</div>} />
            <Route path="statements" element={<div>Statements page</div>} />
            <Route path="documents" element={<div>Documents page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </LanguageContext.Provider>
  );

const navigation = (label = en.ownerManagementNavigation.label) =>
  within(screen.getByRole("navigation", { name: label }));

describe("OwnerManagementLayout", () => {
  test("shows Owners, Statements and Documents as tabs, in that order", () => {
    renderAt("/owners");

    const t = en.ownerManagementNavigation;
    expect(
      navigation()
        .getAllByRole("link")
        .map((link) => link.textContent)
    ).toEqual([t.owners, t.statements, t.documents]);
    expect(navigation().getByRole("link", { name: t.documents }).getAttribute("href")).toBe("/owners/documents");
  });

  test("marks only the documents tab as active on the documents route", () => {
    renderAt("/owners/documents");

    const t = en.ownerManagementNavigation;
    expect(screen.getByText("Documents page")).toBeTruthy();
    expect(navigation().getByRole("link", { name: t.documents }).getAttribute("aria-current")).toBe("page");
    expect(navigation().getByRole("link", { name: t.owners }).getAttribute("aria-current")).toBeNull();
    expect(navigation().getByRole("link", { name: t.statements }).getAttribute("aria-current")).toBeNull();
  });

  test("names the documents tab in the selected language", () => {
    renderAt("/owners/documents", "nl");

    expect(
      navigation(nl.ownerManagementNavigation.label).getByRole("link", { name: nl.ownerManagementNavigation.documents })
    ).toBeTruthy();
  });
});
