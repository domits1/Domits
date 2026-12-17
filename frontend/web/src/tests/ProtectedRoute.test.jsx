import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ProtectedRoute from "../features/auth/ProtectedRoute";
import { useUser } from "../features/auth/UserContext";

jest.mock("../features/auth/UserContext", () => ({ useUser: jest.fn() }));

describe("ProtectedRoute loading state", () => {
  it("shows the shared Domits loading screen while the user is being resolved", () => {
    useUser.mockReturnValue({ role: null, isLoading: true });

    render(
      <MemoryRouter>
        <ProtectedRoute allowedRoles={["Traveler"]}>
          <div>Protected content</div>
        </ProtectedRoute>
      </MemoryRouter>
    );

    expect(screen.getByRole("status", { name: "Loading your Domits experience" })).toBeInTheDocument();
    expect(screen.getByAltText("Domits")).toBeInTheDocument();
    expect(screen.queryByText("Protected content")).not.toBeInTheDocument();
  });
});
