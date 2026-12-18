import React from "react";
import { render, screen } from "@testing-library/react";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import { LanguageContext } from "../../../../context/LanguageContext";
import PlatformCard from "../components/PlatformCard";
import { describePlatformCard } from "./distributionStates";
import { describeDisconnectConfirm } from "./disconnectConfirm";
import { describeConnectGuide } from "./connectGuides";
import { formatSyncTime } from "./syncStatusCard";
import { resolveDistributionTexts } from "./distributionTexts";

// The Distribution tab in Dutch, German and Spanish (#4312). Every language must hold every English text, in the same
// shape, so no label is ever empty or falls back to a key name.
const LANGUAGES = { nl, de, es };

// "a.b.0.text" for every text, so arrays (checklist lines, guide steps) are compared item by item.
const pathsOf = (value, prefix = "") =>
  Object.entries(value).flatMap(([key, child]) =>
    typeof child === "object" && child !== null ? pathsOf(child, `${prefix}${key}.`) : [`${prefix}${key}`]
  );
const valueAt = (root, path) => path.split(".").reduce((node, part) => node[part], root);

describe.each(Object.keys(LANGUAGES))("the %s texts", (language) => {
  const texts = LANGUAGES[language].hostDistribution;

  test("have exactly the same texts as English", () => {
    expect(pathsOf(texts).sort()).toEqual(pathsOf(en.hostDistribution).sort());
  });

  test("leave no text empty", () => {
    pathsOf(texts).forEach((path) => expect(String(valueAt(texts, path)).trim()).not.toBe(""));
  });

  // A placeholder such as {platform} must be filled in every language, or a sentence shows it as it is.
  test("use the same placeholders as English in every text", () => {
    const placeholdersOf = (text) => (String(text).match(/\{\w+\}/g) ?? []).sort();
    pathsOf(en.hostDistribution).forEach((path) =>
      expect([path, placeholdersOf(valueAt(texts, path))]).toEqual([
        path,
        placeholdersOf(valueAt(en.hostDistribution, path)),
      ])
    );
  });

  test("never change a platform name", () => {
    const card = describePlatformCard({ channels: [] }, "TripCom", {}, texts);
    expect(card.description).toContain("Trip.com");
  });

  test("are what the resolver gives for that language", () => {
    expect(resolveDistributionTexts(language)).toBe(texts);
  });
});

describe("the Distribution tab in another language", () => {
  const dutch = resolveDistributionTexts("nl");

  test("a tile reads in the language chosen in the navigation", () => {
    render(
      <LanguageContext.Provider value={{ language: "nl" }}>
        <PlatformCard
          platform={{ otaCode: "Agoda", name: "Agoda" }}
          state={describePlatformCard({ channels: [] }, "Agoda", {}, dutch)}
          onToggle={jest.fn()}
        />
      </LanguageContext.Provider>
    );

    expect(screen.getByText("Niet gekoppeld")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Distributie naar Agoda" })).toBeInTheDocument();
  });

  test("the turn-off confirm and the guides are translated too", () => {
    expect(describeDisconnectConfirm({ otaCode: "Vrbo", upcomingBookingCount: 2 }, dutch).title).toBe("Vrbo uitzetten?");
    expect(describeConnectGuide("agoda", dutch).sections[0].title).toBe("Op Agoda");
  });

  test("dates follow the language", () => {
    const december12 = new Date(2026, 11, 12, 14, 32).getTime();
    const later = new Date(2026, 11, 20).getTime();

    expect(formatSyncTime(december12, later, dutch)).toMatch(/^12 dec/);
    expect(formatSyncTime(december12, later, resolveDistributionTexts("de"))).toMatch(/^12\. Dez/);
    expect(formatSyncTime(december12, later, resolveDistributionTexts("es"))).toMatch(/^12 dic/);
    expect(formatSyncTime(december12, december12 + 60_000, dutch)).toBe("Vandaag, 14:32");
  });
});
