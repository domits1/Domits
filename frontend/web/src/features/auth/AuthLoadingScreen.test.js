import React from "react";
import { render, screen } from "@testing-library/react";
import AuthLoadingScreen from "./AuthLoadingScreen";

describe("AuthLoadingScreen", () => {
  it("shows the Domits brand and an accessible loading status", () => {
    render(<AuthLoadingScreen />);

    expect(screen.getByRole("status", { name: "Loading your Domits experience" })).toBeInTheDocument();
    expect(screen.getByAltText("Domits")).toBeInTheDocument();
    expect(screen.getByText("Loading...")).toBeInTheDocument();
    expect(screen.getByText("Getting everything ready for you.")).toBeInTheDocument();
  });
});
