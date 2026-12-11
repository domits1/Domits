import { Auth } from "aws-amplify";
import fetchUserInfo from "./GetUserInfo";

jest.mock("aws-amplify", () => ({ Auth: { currentUserInfo: jest.fn() } }));

describe("fetchUserInfo", () => {
  it("gives no attributes and logs nothing for a visitor who is not signed in", async () => {
    Auth.currentUserInfo.mockResolvedValue(null);
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

    await expect(fetchUserInfo()).resolves.toEqual({});
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("gives the attributes of the signed-in user", async () => {
    Auth.currentUserInfo.mockResolvedValue({ attributes: { "custom:group": "Host" } });

    await expect(fetchUserInfo()).resolves.toEqual({ "custom:group": "Host" });
  });
});
