import React from "react";
import { render, screen } from "@testing-library/react";
import { LanguageContext } from "../../../../context/LanguageContext.js";
import PropertyContainer from "../views/propertyContainer";

jest.mock("../components/imageGallery", () => () => null);
jest.mock("../views/amenitiesContainer", () => () => null);
jest.mock("../components/description", () => () => null);
jest.mock("../views/RangeCalendar", () => () => null);
jest.mock("../components/WhereYoullStay", () => () => null);
jest.mock("../components/HostSection", () => () => null);
jest.mock("../../../review/components/PublicReviews", () => () => null);
jest.mock("../views/locationSection", () => () => null);

const noop = () => {};

const buildProperty = (cancellationPolicy) => ({
  images: [],
  pricing: {},
  generalDetails: [],
  property: { id: "property-1", description: "" },
  amenities: [],
  calendarAvailability: { externalBlockedDates: [] },
  rules: [],
  checkIn: { checkIn: {}, checkOut: {} },
  cancellationPolicy,
});

const renderWithLanguage = (language, cancellationPolicy) =>
  render(
    <LanguageContext.Provider value={{ language }}>
      <PropertyContainer property={buildProperty(cancellationPolicy)} setCheckInDate={noop} setCheckOutDate={noop} />
    </LanguageContext.Provider>
  );

describe("PropertyContainer cancellation policy text", () => {
  test("shows the title and the policy text in Dutch", () => {
    renderWithLanguage("nl", "flexible");

    expect(screen.getByRole("heading", { name: "Annuleringsvoorwaarden" })).toBeInTheDocument();
    expect(screen.getByText("Flexibel (volledige terugbetaling tot 1 dag voor check-in)")).toBeInTheDocument();
  });

  test("finds the text of a policy with a two-word id", () => {
    renderWithLanguage("de", "semi-strict");

    expect(screen.getByText("Semi-strikt (volle Rückerstattung bis 60 Tage vor Check-in)")).toBeInTheDocument();
  });

  test("falls back to English without a language", () => {
    render(<PropertyContainer property={buildProperty("non-refundable")} setCheckInDate={noop} setCheckOutDate={noop} />);

    expect(screen.getByRole("heading", { name: "Cancellation Policy" })).toBeInTheDocument();
    expect(screen.getByText("Non-refundable (No refunds provided)")).toBeInTheDocument();
  });

  test("shows the policy name once", () => {
    renderWithLanguage("en", "firm");

    expect(screen.getAllByText(/^Firm\b/)).toHaveLength(1);
  });
});
