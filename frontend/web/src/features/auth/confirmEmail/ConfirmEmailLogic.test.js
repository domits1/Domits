import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Auth } from "aws-amplify";
import FlowContext from "../../../services/FlowContext";
import { useConfirmEmailLogic } from "./ConfirmEmailLogic";

const mockNavigate = jest.fn();

jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

jest.mock("aws-amplify", () => ({
  Auth: {
    confirmSignUp: jest.fn(),
    signIn: jest.fn(),
    resendSignUp: jest.fn(),
  },
}));

const confirmEmailAs = async ({ isHost, redirect }) => {
  const wrapper = ({ children }) => (
    <MemoryRouter initialEntries={[{ pathname: "/confirm-email", state: { email: "a@b.c", password: "pw", redirect } }]}>
      <FlowContext.Provider value={{ flowState: { isHost }, setFlowState: () => {} }}>{children}</FlowContext.Provider>
    </MemoryRouter>
  );
  const { result } = renderHook(() => useConfirmEmailLogic(), { wrapper });

  result.current.inputRef.current = [{ value: "123456" }];
  act(() => result.current.handleComplete("123456"));
  act(() => result.current.onSubmit());

  await waitFor(() => expect(mockNavigate).toHaveBeenCalled());
};

describe("where a new account lands after confirming the email", () => {
  beforeEach(() => {
    Auth.confirmSignUp.mockResolvedValue("SUCCESS");
    Auth.signIn.mockResolvedValue({});
  });

  it("sends a new host to the onboarding settings", async () => {
    await confirmEmailAs({ isHost: true });

    expect(mockNavigate).toHaveBeenCalledWith("/hostdashboard/settings/onboarding");
  });

  it("sends a new guest to the home page", async () => {
    await confirmEmailAs({ isHost: false });

    expect(mockNavigate).toHaveBeenCalledWith("/");
  });

  it("keeps the redirect the host came with", async () => {
    await confirmEmailAs({ isHost: true, redirect: encodeURIComponent("/hostdashboard/listings") });

    expect(mockNavigate).toHaveBeenCalledWith("/hostdashboard/listings");
  });
});
