import React from "react";
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import RegistrationNumber from "../HostVerifyRegistrationNumber";
import useFormStoreHostOnboarding from "../../../hostonboarding/stores/formStoreHostOnboarding";
import { useBuilder } from "../../../../context/propertyBuilderContext";
import { useOnboardingFlow } from "../../../hostonboarding/hooks/useOnboardingFlow";

jest.mock("../../../../context/propertyBuilderContext", () => ({
  useBuilder: jest.fn(),
}));

jest.mock("../../../hostonboarding/hooks/useOnboardingFlow", () => ({
  useOnboardingFlow: jest.fn(),
}));

describe("accommodation onboarding hand-off of the booking type", () => {
  let builder;

  beforeEach(() => {
    useFormStoreHostOnboarding.getState().resetOnboardingState();
    builder = { addProperty: jest.fn() };
    useBuilder.mockReturnValue(builder);
    useOnboardingFlow.mockReturnValue({ prevPath: "/back", nextPath: "/next" });
  });

  const proceed = () => {
    render(
      <MemoryRouter>
        <RegistrationNumber />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByRole("button", { name: "Proceed" }));
  };

  it("sends Request first when the host never changed the booking type", () => {
    proceed();

    expect(builder.addProperty).toHaveBeenCalledWith(expect.objectContaining({ bookingType: "inquiry" }));
  });

  it("sends the booking type the host picked", () => {
    useFormStoreHostOnboarding.getState().setBookingType("direct");

    proceed();

    expect(builder.addProperty).toHaveBeenCalledWith(expect.objectContaining({ bookingType: "direct" }));
  });
});
