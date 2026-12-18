/**
 * @jest-environment jsdom
 */

import React from "react";
import "@testing-library/jest-dom";
import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import HostIntegrations from "./HostIntegrations";
import { LanguageContext } from "../../context/LanguageContext";
import { getIdToken } from "../../services/getAccessToken";
import { loadChannexAccess } from "./channexadmin/channexCertificationAccess";

jest.mock("../../services/getAccessToken", () =>
  require("./testUtils/authorizedFetchMocks").createGetAccessTokenMock()
);

jest.mock("./hostmessages/context/AuthContext", () =>
  require("./testUtils/authorizedFetchMocks").createAuthContextMock()
);

jest.mock("./hostmessages/hooks/useAuth", () => require("./testUtils/authorizedFetchMocks").createUseAuthMock());

jest.mock("./channexadmin/channexCertificationAccess", () => ({ loadChannexAccess: jest.fn() }));

const { mockJsonResponse } = require("./testUtils/authorizedFetchMocks");

const renderPage = (language = "en") =>
  render(
    <MemoryRouter>
      <LanguageContext.Provider value={{ language }}>
        <HostIntegrations />
      </LanguageContext.Provider>
    </MemoryRouter>
  );

const cardOf = (name) => screen.getByRole("heading", { name, level: 2 }).closest("article");

describe("HostIntegrations marketplace cards", () => {
  beforeEach(() => {
    globalThis.fetch = jest.fn().mockResolvedValue(mockJsonResponse([]));
    getIdToken.mockReset().mockResolvedValue("id-token-1");
    loadChannexAccess.mockReset().mockResolvedValue(true);
  });

  test("sends the SiteMinder card to its own page once SiteMinder is on", () => {
    process.env.REACT_APP_SITEMINDER_API_URL = "https://siteminder.example.test";
    try {
      renderPage();
      expect(within(cardOf("SiteMinder")).getByRole("link", { name: "Connect" })).toHaveAttribute(
        "href",
        "/hostdashboard/integrations-marketplace/siteminder"
      );
    } finally {
      delete process.env.REACT_APP_SITEMINDER_API_URL;
    }
  });

  test("shows one card per integration with its category, status and description", async () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "Integration marketplace", level: 1 })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Integrations" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(16);

    const pricelabs = within(cardOf("PriceLabs"));
    expect(pricelabs.getByText("Revenue management")).toBeInTheDocument();
    expect(pricelabs.getByText("Available")).toBeInTheDocument();
    expect(
      pricelabs.getByText(
        "Optimize your nightly rates with dynamic pricing based on market demand and property performance."
      )
    ).toBeInTheDocument();
    expect(within(cardOf("Truvi")).getByText("In development")).toBeInTheDocument();
    await screen.findByText("Connect your WhatsApp Business");
  });

  test("sends the booking channels to the Distribution page for a host with access to it", async () => {
    renderPage();

    for (const name of ["Airbnb", "Booking.com", "Vrbo"]) {
      const connect = await within(cardOf(name)).findByRole("link", { name: "Connect" });
      expect(connect).toHaveAttribute("href", "/hostdashboard/distribution");
      expect(within(cardOf(name)).getByText("Available")).toBeInTheDocument();
    }
    await screen.findByText("Connect your WhatsApp Business");
  });

  test("sends the booking channels to Sales, as On request, for a host without access to Distribution", async () => {
    loadChannexAccess.mockResolvedValue(false);
    renderPage();

    for (const name of ["Airbnb", "Booking.com", "Vrbo"]) {
      const card = within(cardOf(name));
      expect(card.getByRole("link", { name: "Talk to Sales" })).toHaveAttribute("href", "/contact");
      expect(card.getByText("On request")).toBeInTheDocument();
      expect(card.queryByRole("link", { name: "Connect" })).not.toBeInTheDocument();
    }
    await screen.findByText("Connect your WhatsApp Business");
    await waitFor(() => expect(loadChannexAccess).toHaveBeenCalled());
    expect(within(cardOf("Airbnb")).queryByRole("link", { name: "Connect" })).not.toBeInTheDocument();
  });

  test("treats a failed access check like no access", async () => {
    loadChannexAccess.mockRejectedValue(new Error("offline"));
    renderPage();

    await screen.findByText("Connect your WhatsApp Business");
    await waitFor(() => expect(loadChannexAccess).toHaveBeenCalled());
    expect(within(cardOf("Vrbo")).getByRole("link", { name: "Talk to Sales" })).toHaveAttribute("href", "/contact");
  });

  test("sends the other tools, except WhatsApp, to the contact page", async () => {
    renderPage();

    ["PriceLabs", "Channex", "SiteMinder", "Truvi", "RemoteLock"].forEach((name) => {
      expect(within(cardOf(name)).getByRole("link", { name: "Talk to Sales" })).toHaveAttribute("href", "/contact");
    });
    await screen.findByText("Connect your WhatsApp Business");
  });

  test("lets the WhatsApp card open the existing WhatsApp connection on the same page", async () => {
    renderPage();

    const setUp = within(cardOf("WhatsApp")).getByRole("link", { name: "Set up WhatsApp" });
    expect(setUp).toHaveAttribute("href", "#whatsapp-connection");
    await screen.findByText("Connect your WhatsApp Business");
    expect(document.getElementById("whatsapp-connection")).toContainElement(
      screen.getByText("Connect your WhatsApp Business")
    );
  });

  test("shows the first letter of the name while there is no logo, hidden from screen readers", async () => {
    renderPage();

    const logo = within(cardOf("SiteMinder")).getByText("S");
    expect(logo).toHaveAttribute("aria-hidden", "true");
    await screen.findByText("Connect your WhatsApp Business");
  });

  test("uses the language of the host", async () => {
    renderPage("nl");

    expect(screen.getByRole("heading", { name: "Integratie-marketplace", level: 1 })).toBeInTheDocument();
    expect(within(cardOf("PriceLabs")).getByText("Beschikbaar")).toBeInTheDocument();
    expect(within(cardOf("Truvi")).getByRole("link", { name: "Neem contact op met Sales" })).toHaveAttribute(
      "href",
      "/contact"
    );
    await screen.findByText("Connect your WhatsApp Business");
  });
});
