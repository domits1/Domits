import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Auth } from "aws-amplify";
import { LanguageContext } from "../../context/LanguageContext";
import FlowContext from "../../services/FlowContext";
import Header from "./Header";

jest.mock("aws-amplify", () => ({
  Auth: { currentAuthenticatedUser: jest.fn() },
}));
jest.mock("../../features/destinations/hooks/useDestinationMenu", () => ({
  useDestinationMenu: () => [],
}));

const alert = {
  id: "alert-1", type: "review", property: "Canal House", message: "Guest feedback",
  timestamp: "invalid date", read: false,
};

const header = (props = {}, path = "/hostdashboard") => (
  <MemoryRouter initialEntries={[path]}>
    <FlowContext.Provider value={{ setFlowState: jest.fn() }}>
      <LanguageContext.Provider value={{ language: "nl", setLanguage: jest.fn() }}>
        <Header setSearchResults={jest.fn()} setLoading={jest.fn()} {...props} />
      </LanguageContext.Provider>
    </FlowContext.Provider>
  </MemoryRouter>
);

beforeEach(() => {
  Auth.currentAuthenticatedUser.mockResolvedValue({
    attributes: { "custom:group": "Host", given_name: "Alex" },
  });
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

test("the host header hides the bell when the app supplies no alert data", async () => {
  await act(async () => { render(header()); });
  expect(screen.queryByRole("button", { name: /Beoordelingsmeldingen/ })).not.toBeInTheDocument();
});

test("the Header passes loading, error, and loaded alerts to the localized bell", async () => {
  const { rerender } = render(header({ notificationsLoading: true }));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Beoordelingsmeldingen" }));
  expect(screen.getByRole("status")).toHaveTextContent("Meldingen laden");

  rerender(header({ notificationsError: true }));
  expect(screen.getByRole("alert")).toHaveTextContent("Meldingen konden niet worden geladen");

  rerender(header({ notificationAlerts: [alert] }));
  expect(screen.getByRole("button", { name: "Beoordelingsmeldingen, 1 ongelezen" })).toBeInTheDocument();
  expect(screen.getByText("Nieuwe beoordeling")).toBeInTheDocument();
  expect(screen.getByText("Canal House")).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Beoordelingsmeldingen" }).querySelector("time")).toBeNull();
  expect(screen.queryByText("Invalid Date")).not.toBeInTheDocument();

  rerender(header({ notificationAlerts: [] }));
  expect(screen.getByRole("status")).toHaveTextContent("Nog geen meldingen.");
});

test("guest routes hide the bell even when alert data is supplied", async () => {
  await act(async () => { render(header({ notificationAlerts: [alert] }, "/")); });
  expect(screen.queryByRole("button", { name: /Beoordelingsmeldingen/ })).not.toBeInTheDocument();
});
