import React from "react";
import { render, screen } from "@testing-library/react";
import { Auth } from "aws-amplify";
import { UserProvider, useUser } from "./UserContext";

jest.mock("aws-amplify", () => ({ Auth: { currentAuthenticatedUser: jest.fn() } }));
jest.mock("../hostdashboard/services/teamService", () => ({ fetchMemberships: async () => [] }));

function UserState() {
  const { user, role, isLoading } = useUser();
  const userText = user ? role : "no user";
  return <output>{isLoading ? "loading" : userText}</output>;
}

describe("UserProvider", () => {
  beforeEach(() => {
    Auth.currentAuthenticatedUser.mockReset();
  });

  it("loads the signed-in Domits user by default", async () => {
    Auth.currentAuthenticatedUser.mockResolvedValue({ attributes: { "custom:group": "Host" } });

    render(
      <UserProvider>
        <UserState />
      </UserProvider>
    );

    expect(await screen.findByText("Host")).toBeInTheDocument();
  });

  it("asks Amplify nothing and finishes without a user when it must not load the user", async () => {
    render(
      <UserProvider loadsUser={false}>
        <UserState />
      </UserProvider>
    );

    expect(await screen.findByText("no user")).toBeInTheDocument();
    expect(Auth.currentAuthenticatedUser).not.toHaveBeenCalled();
  });
});
