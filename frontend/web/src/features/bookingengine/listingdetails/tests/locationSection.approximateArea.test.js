import React from "react";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { LanguageContext } from "../../../../context/LanguageContext.js";
import LocationSection from "../views/locationSection";

jest.mock("react-icons/fa", () => ({
  FaMapMarkerAlt: () => <span data-testid="icon-marker" />,
}));

const MAP_TITLE = "Where you'll be";
const address = {
  street: "Damstraat",
  houseNumber: "4711",
  houseNumberExtension: "zwart",
  postalCode: "1012AB",
  city: "Amsterdam",
  country: "Netherlands",
};

const renderSection = (location) =>
  render(
    <LanguageContext.Provider value={{ language: "en", setLanguageAndStore: jest.fn() }}>
      <LocationSection location={location} />
    </LanguageContext.Provider>
  );

const getCircle = (container) => container.querySelector(".location-section__approx-overlay");

describe("LocationSection approximate area", () => {
  test("centres the map on the coordinates, without a pin, and sizes the circle", () => {
    const { container } = renderSection({ ...address, latitude: 52.37, longitude: 4.89 });
    const src = new URL(screen.getByTitle(MAP_TITLE).src);
    expect(src.searchParams.get("ll")).toBe("52.37,4.89");
    expect(src.searchParams.has("q")).toBe(false);
    const circle = getCircle(container);
    expect(circle).toHaveClass("location-section__approx-overlay--point");
    expect(circle.style.getPropertyValue("--approx-area-size")).toMatch(/^\d+px$/);
  });

  test.each([
    ["null", { latitude: null, longitude: null }],
    ["undefined", {}],
    ["NaN", { latitude: Number.NaN, longitude: Number.NaN }],
    ["invalid strings", { latitude: "abc", longitude: "def" }],
    ["numeric strings", { latitude: "52.37", longitude: "4.89" }],
  ])("uses the city and the unchanged circle when coordinates are %s", (_label, coordinates) => {
    const { container } = renderSection({ ...address, ...coordinates });
    const src = new URL(screen.getByTitle(MAP_TITLE).src);
    expect(src.searchParams.get("q")).toBe("Amsterdam, Netherlands");
    expect(src.searchParams.has("ll")).toBe(false);
    const circle = getCircle(container);
    expect(circle).not.toHaveClass("location-section__approx-overlay--point");
    expect(circle.getAttribute("style")).toBeNull();
  });

  test.each([
    ["with coordinates", { latitude: 52.37, longitude: 4.89 }],
    ["without coordinates", {}],
  ])("never uses the street, house number, extension or postal code in the map address %s", (_label, coordinates) => {
    renderSection({ ...address, ...coordinates });
    expect(decodeURIComponent(screen.getByTitle(MAP_TITLE).src)).not.toMatch(/Damstraat|4711|zwart|1012AB/);
  });
});
