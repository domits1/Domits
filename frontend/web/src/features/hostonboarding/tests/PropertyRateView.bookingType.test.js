import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import PropertyRateView from "../views/10_PropertyRateView";
import PropertyAvailabilityView from "../views/11_PropertyAvailabilityView";
import useFormStoreHostOnboarding from "../stores/formStoreHostOnboarding";
import { useBuilder } from "../../../context/propertyBuilderContext";
import { useOnboardingFlow } from "../hooks/useOnboardingFlow";

jest.mock("../../../context/propertyBuilderContext", () => ({
  useBuilder: jest.fn(),
}));

jest.mock("../hooks/useOnboardingFlow", () => ({
  useOnboardingFlow: jest.fn(),
}));

jest.mock("../../hostdashboard/hostcalendar/views/Calender", () => () => <div data-testid="calendar" />);

const renderView = (view) =>
  render(
    <MemoryRouter>
      {view}
    </MemoryRouter>
  );

describe("onboarding booking type", () => {
  beforeEach(() => {
    useFormStoreHostOnboarding.getState().resetOnboardingState();
    useBuilder.mockReturnValue({ addPricing: jest.fn(), addProperty: jest.fn() });
    useOnboardingFlow.mockReturnValue({ flowKey: "boat", prevPath: "/back", nextPath: "/next" });
  });

  it("offers Request first as the default on the pricing step", () => {
    renderView(<PropertyRateView />);

    expect(screen.getByLabelText("Booking type")).toHaveValue("inquiry");
  });

  it("keeps the booking type the host picks on the pricing step", () => {
    renderView(<PropertyRateView />);

    fireEvent.change(screen.getByLabelText("Booking type"), { target: { value: "direct" } });

    expect(useFormStoreHostOnboarding.getState().accommodationDetails.bookingType).toBe("direct");
  });

  it("sends the chosen booking type with a boat or camper listing", () => {
    const builder = { addProperty: jest.fn() };
    useBuilder.mockReturnValue(builder);
    useFormStoreHostOnboarding.getState().setBookingType("direct");

    renderView(<PropertyAvailabilityView />);
    fireEvent.click(screen.getByRole("button", { name: "Proceed" }));

    expect(builder.addProperty).toHaveBeenCalledWith(expect.objectContaining({ bookingType: "direct" }));
  });

  it("sends Request first with a boat or camper listing when the host never changed it", () => {
    const builder = { addProperty: jest.fn() };
    useBuilder.mockReturnValue(builder);

    renderView(<PropertyAvailabilityView />);
    fireEvent.click(screen.getByRole("button", { name: "Proceed" }));

    expect(builder.addProperty).toHaveBeenCalledWith(expect.objectContaining({ bookingType: "inquiry" }));
  });
});
