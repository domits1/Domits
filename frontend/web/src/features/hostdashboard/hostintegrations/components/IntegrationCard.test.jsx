import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import IntegrationCard from "./IntegrationCard";
import { INTEGRATION_CATALOG } from "../utils/integrationCatalog";
import en from "../../../../content/en.json";

const texts = en.hostIntegrations;
const renderCard = (id) =>
  render(
    <MemoryRouter>
      <IntegrationCard integration={INTEGRATION_CATALOG.find((integration) => integration.id === id)} texts={texts} />
    </MemoryRouter>
  );

describe("IntegrationCard", () => {
  test.each([
    ["airbnb", "Airbnb"],
    ["bookingcom", "Booking.com"],
    ["vrbo", "Vrbo"],
  ])("the %s card connects on the Distribution page", (id, name) => {
    renderCard(id);

    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Connect" })).toHaveAttribute("href", "/hostdashboard/distribution");
    expect(screen.queryByRole("link", { name: "Talk to Sales" })).not.toBeInTheDocument();
  });

  test("a card without its own flow still goes to Sales", () => {
    renderCard("truvi");

    expect(screen.getByRole("link", { name: "Talk to Sales" })).toHaveAttribute("href", "/contact");
  });
});
