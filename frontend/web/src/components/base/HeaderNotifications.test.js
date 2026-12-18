import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Auth } from "aws-amplify";
import { LanguageContext } from "../../context/LanguageContext";
import FlowContext from "../../services/FlowContext";
import Header from "./Header";
import { fetchPropertySummaries } from "../../features/guestdashboard/services/propertySummaryService";
import ReviewNotificationsRoute from "../../features/hostdashboard/notifications/ReviewNotificationsRoute";

jest.mock("../../features/guestdashboard/services/propertySummaryService");

jest.mock("aws-amplify", () => ({
  Auth: { currentAuthenticatedUser: jest.fn(), currentSession: jest.fn() },
}));
jest.mock("../../features/destinations/hooks/useDestinationMenu", () => ({
  useDestinationMenu: () => [],
}));

const alert = {
  id: "alert-1", alert_type: "NEW_REVIEW", property_id: "property-1",
  created_at: "invalid date", status: "UNREAD",
};

const header = (path = "/hostdashboard") => (
  <MemoryRouter initialEntries={[path]}>
    <FlowContext.Provider value={{ setFlowState: jest.fn() }}>
      <LanguageContext.Provider value={{ language: "nl", setLanguage: jest.fn() }}>
        <Header setSearchResults={jest.fn()} setLoading={jest.fn()} />
        <Routes>
          <Route path="/hostdashboard" element={null} />
          <Route path="/hostdashboard/review-notifications" element={<ReviewNotificationsRoute />} />
          <Route path="/" element={null} />
        </Routes>
      </LanguageContext.Provider>
    </FlowContext.Provider>
  </MemoryRouter>
);

beforeEach(() => {
  globalThis.fetch = jest.fn();
  fetchPropertySummaries.mockResolvedValue({
    "property-1": { title: "Canal House" }, "property-2": { title: "Garden Studio" },
  });
  Auth.currentAuthenticatedUser.mockResolvedValue({
    attributes: { "custom:group": "Host", given_name: "Alex" },
  });
  Auth.currentSession.mockResolvedValue({ getIdToken: () => ({ getJwtToken: () => "host-token" }) });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

test("the host Header shows the bell while fetching and displays the total unread count", async () => {
  let respond;
  globalThis.fetch.mockReturnValue(new Promise(resolve => { respond = resolve; }));
  render(header());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Beoordelingsmeldingen" }));
  expect(screen.getByRole("status")).toHaveTextContent("Meldingen laden");
  expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining("/reviews/alerts?limit=10"),
    expect.objectContaining({ headers: { Authorization: "host-token" } }));

  await act(async () => respond({ ok: true, json: async () => ({ alerts: [alert], unread_count: 21 }) }));
  expect(screen.getByRole("button", { name: "Beoordelingsmeldingen, 21 ongelezen" })).toBeInTheDocument();
  expect(screen.getByText("Nieuwe beoordeling")).toBeInTheDocument();
  expect(screen.getByText("property-1")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Beoordelingsmeldingen" }).querySelector("time")).toBeNull();
});

test("the Header shows an empty state after the API confirms there are no alerts", async () => {
  globalThis.fetch.mockResolvedValue({ ok: true, json: async () => ({ alerts: [], unread_count: 0 }) });
  await act(async () => { render(header()); });
  fireEvent.click(screen.getByRole("button", { name: "Beoordelingsmeldingen, 0 ongelezen" }));
  expect(screen.getByRole("status")).toHaveTextContent("Nog geen meldingen.");
});

test("the bell stays visible if the request fails", async () => {
  globalThis.fetch.mockResolvedValue({ ok: false });
  await act(async () => { render(header()); });
  fireEvent.click(screen.getByRole("button", { name: "Beoordelingsmeldingen" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Meldingen konden niet worden geladen");
});

test("guest routes do not show the bell or fetch alerts", async () => {
  await act(async () => { render(header("/")); });
  expect(screen.queryByRole("button", { name: /Beoordelingsmeldingen/ })).not.toBeInTheDocument();
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test("the bell link opens the list and loads authenticated alerts across API pages", async () => {
  const page = (alerts, next_cursor = null) =>
    ({ ok: true, json: async () => ({ alerts, unread_count: 1, next_cursor }) });
  globalThis.fetch.mockResolvedValueOnce(page([alert]))
    .mockResolvedValueOnce(page([alert], "page-two"))
    .mockResolvedValueOnce(page([{
      ...alert, id: "alert-2", property_id: "property-2", status: "READ", alert_type: "LOW_RATING",
    }]));
  render(header());
  fireEvent.click(await screen.findByRole("button", { name: "Beoordelingsmeldingen, 1 ongelezen" }));
  fireEvent.click(screen.getByRole("link", { name: "Alle meldingen bekijken" }));
  expect(await screen.findByRole("heading", { name: "Beoordelingsmeldingen" })).toBeInTheDocument();
  expect(await screen.findByRole("link", { name: "Accommodatie bekijken voor Garden Studio" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Alle meldingen (2)" })).toBeInTheDocument();
  expect(globalThis.fetch).toHaveBeenLastCalledWith(expect.stringContaining("/reviews/alerts?limit=100&cursor=page-two"),
    expect.objectContaining({ headers: { Authorization: "host-token" } }));
});

test("the review notifications route shows a localized error when the API fails", async () => {
  globalThis.fetch.mockResolvedValue({ ok: false });
  render(header("/hostdashboard/review-notifications"));

  expect(await screen.findByText("Meldingen konden niet worden geladen. Probeer het later opnieuw.", {
    selector: '[role="alert"]',
  })).toBeInTheDocument();
  expect(screen.queryByText("Nog geen beoordelingsmeldingen.")).not.toBeInTheDocument();
  expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining("/reviews/alerts?limit=100"),
    expect.objectContaining({ headers: { Authorization: "host-token" } }));
});

test("the list keeps earlier alerts when a later API page fails", async () => {
  globalThis.fetch.mockImplementation(async (url) => {
    if (url.includes("cursor=")) return { ok: false };
    return { ok: true, json: async () => ({
      alerts: [alert], unread_count: 1, next_cursor: "page-two",
    }) };
  });

  render(header("/hostdashboard/review-notifications"));

  expect(await screen.findByRole("alert")).toHaveTextContent("Sommige meldingen konden niet worden geladen");
  expect(await screen.findByRole("link", { name: "Accommodatie bekijken voor Canal House" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Alle meldingen (1)" })).toBeInTheDocument();
  expect(screen.queryByText("Geen beoordeling beschikbaar")).not.toBeInTheDocument();
});
