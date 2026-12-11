import React from "react";
import { render, screen, within } from "@testing-library/react";
import HostSettingsDirectBookingRatePlan from "./HostSettingsDirectBookingRatePlan";
import { getWebsiteRatePlan } from "../services/websiteRatePlanService";
import { LanguageContext } from "../../../../context/LanguageContext";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";

jest.mock("../services/websiteRatePlanService", () => ({
  getWebsiteRatePlan: jest.fn(),
}));

jest.mock("../components/SettingsSubPage", () => ({
  __esModule: true,
  default: ({ children, title }) => (
    <main>
      <h1>{title}</h1>
      {children}
    </main>
  ),
}));

const copyByLanguage = { en, nl, de, es };
const copyOf = (language) => copyByLanguage[language].settings.ratePlans.directBooking;

const renderPage = (language = "en") =>
  render(
    <LanguageContext.Provider value={{ language }}>
      <HostSettingsDirectBookingRatePlan />
    </LanguageContext.Provider>
  );

const yourRateHeading = (name) => screen.findByRole("heading", { level: 2, name });

describe("HostSettingsDirectBookingRatePlan", () => {
  beforeEach(() => {
    getWebsiteRatePlan.mockReset();
  });

  test("shows 4.5% as the host's own rate on the Elite plan", async () => {
    getWebsiteRatePlan.mockResolvedValue({ plan: "elite", status: "ACTIVE" });

    renderPage();

    expect(await yourRateHeading("4.5% per reservation")).toBeInTheDocument();
    expect(screen.getByText("Your plan: Elite")).toBeInTheDocument();
  });

  test("shows 4.9% as the host's own rate on the Essentials plan", async () => {
    getWebsiteRatePlan.mockResolvedValue({ plan: "essentials", status: "ACTIVE" });

    renderPage();

    expect(await yourRateHeading("4.9% per reservation")).toBeInTheDocument();
    expect(screen.getByText("Your plan: Essentials")).toBeInTheDocument();
  });

  test("works out the examples at the host's own rate", async () => {
    getWebsiteRatePlan.mockResolvedValue({ plan: "elite", status: "ACTIVE" });

    renderPage();

    const example = (await screen.findAllByText(/Domits Host Fee/))[0].closest(".direct-booking-example");
    expect(within(example).getByText("€500.00")).toBeInTheDocument();
    expect(within(example).getByText("Domits Host Fee: €22.50")).toBeInTheDocument();
  });

  test("lists both plan rates, marks the host's plan and has no revenue tier table", async () => {
    getWebsiteRatePlan.mockResolvedValue({ plan: "elite", status: "ACTIVE" });

    renderPage();
    await yourRateHeading("4.5% per reservation");

    const rates = screen.getByRole("list", { name: "Rate per plan" });
    const [essentials, elite] = within(rates).getAllByRole("listitem");
    expect(within(essentials).getByText("Essentials")).toBeInTheDocument();
    expect(within(essentials).getByText("4.9%")).toBeInTheDocument();
    expect(within(essentials).queryByText("Your plan")).not.toBeInTheDocument();
    expect(within(elite).getByText("Elite")).toBeInTheDocument();
    expect(within(elite).getByText("4.5%")).toBeInTheDocument();
    expect(within(elite).getByText("Your plan")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/annual/i)).not.toBeInTheDocument();
  });

  test("says the fee is only over the nights, paid by the host, free for the guest and includes Stripe costs", async () => {
    getWebsiteRatePlan.mockResolvedValue({ plan: "essentials", status: "ACTIVE" });

    renderPage();
    await yourRateHeading("4.9% per reservation");

    expect(
      screen.getByText("The fee is calculated only over the nights. The cleaning fee and taxes are not included.")
    ).toBeInTheDocument();
    expect(screen.getAllByText("The host pays the fee. The guest pays no Domits fee.").length).toBeGreaterThan(0);
    expect(screen.getByText("Stripe payment costs are included in the fee. You pay nothing extra.")).toBeInTheDocument();
  });

  test("tells the host when the plan cannot be loaded and shows no rate of its own", async () => {
    getWebsiteRatePlan.mockRejectedValue(new Error("network down"));

    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(copyOf("en").rateLoadError);
    expect(screen.queryByText(/Your plan:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Domits Host Fee/)).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Rate per plan" })).toBeInTheDocument();
  });

  test("shows the loading text and no rate of its own while the plan is still loading", async () => {
    getWebsiteRatePlan.mockReturnValue(new Promise(() => undefined));

    renderPage();

    expect(screen.getByText(copyOf("en").rateLoading)).toBeInTheDocument();
    expect(screen.queryByText(/Your plan:/)).not.toBeInTheDocument();
    expect(screen.queryByText("Your plan")).not.toBeInTheDocument();
    expect(screen.queryByText(/Domits Host Fee/)).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Rate per plan" })).toBeInTheDocument();
  });

  test.each([null, {}, { plan: "enterprise" }])("treats an answer without a known plan (%p) as a failed load", async (answer) => {
    getWebsiteRatePlan.mockResolvedValue(answer);

    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(copyOf("en").rateLoadError);
    expect(screen.queryByText(/Your plan:/)).not.toBeInTheDocument();
  });

  test.each([
    ["nl", "4,5% per reservering", "De vergoeding wordt alleen over de nachten berekend. Schoonmaakkosten en belastingen tellen niet mee."],
    ["de", "4,5\u00a0% pro Reservierung", "Die Gebühr wird nur auf die Übernachtungen berechnet. Reinigungsgebühr und Steuern zählen nicht dazu."],
    ["es", "4,5\u00a0% por reserva", "La comisión se calcula solo sobre las noches. La tarifa de limpieza y los impuestos no se incluyen."],
  ])("has every text of the page in %s and shows the rate in its format", async (language, heading, nightsOnly) => {
    expect(Object.keys(copyOf(language)).sort()).toEqual(Object.keys(copyOf("en")).sort());
    getWebsiteRatePlan.mockResolvedValue({ plan: "elite", status: "ACTIVE" });

    renderPage(language);

    expect(await screen.findByRole("heading", { level: 2, name: heading })).toBeInTheDocument();
    expect(screen.getByText(nightsOnly)).toBeInTheDocument();
  });
});
