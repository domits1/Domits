import { describe, expect, it, jest } from "@jest/globals";
import { ContactLookupError, UserContactRepository } from "../../functions/Truvi-Integration/data/userContactRepository.js";

const lambdaAnswer = (statusCode, attributes) => ({
  Payload: new TextEncoder().encode(JSON.stringify({ statusCode, body: JSON.stringify([{ Attributes: attributes }]) })),
});

describe("UserContactRepository", () => {
  it("returns the email and full name of a user through GetUserInfo", async () => {
    const client = {
      send: jest.fn(async () =>
        lambdaAnswer(200, [
          { Name: "email", Value: "host@example.com" },
          { Name: "given_name", Value: "Anna" },
          { Name: "family_name", Value: "de Vries" },
        ])
      ),
    };
    const repository = new UserContactRepository({ client });

    expect(await repository.getHost("host-1")).toEqual({ email: "host@example.com", name: "Anna de Vries" });
    expect(client.send.mock.calls[0][0].input).toEqual({
      FunctionName: "GetUserInfo",
      Payload: JSON.stringify({ UserId: "host-1" }),
    });
  });

  it("asks GetUserInfo only once per user", async () => {
    const client = { send: jest.fn(async () => lambdaAnswer(200, [{ Name: "email", Value: "guest@example.com" }])) };
    const repository = new UserContactRepository({ client });

    expect(await repository.getGuestEmail("guest-1")).toBe("guest@example.com");
    expect(await repository.getGuestEmail("guest-1")).toBe("guest@example.com");
    expect(client.send).toHaveBeenCalledTimes(1);
  });

  it("returns null without calling GetUserInfo when there is no user id", async () => {
    const client = { send: jest.fn() };
    const repository = new UserContactRepository({ client });

    expect(await repository.getGuestEmail(undefined)).toBeNull();
    expect(client.send).not.toHaveBeenCalled();
  });

  it("throws when GetUserInfo does not answer with 200", async () => {
    const client = { send: jest.fn(async () => lambdaAnswer(500, [])) };
    const repository = new UserContactRepository({ client });

    await expect(repository.getHost("host-1")).rejects.toThrow(new ContactLookupError("GetUserInfo returned status 500"));
  });

  it.each([
    ["the call fails", async () => Promise.reject(Object.assign(new Error("denied for jane@example.com"), { name: "AccessDeniedException" })), "AccessDeniedException"],
    ["the answer is not JSON", async () => ({ Payload: new TextEncoder().encode("jane@example.com") }), "SyntaxError"],
  ])("throws a ContactLookupError without the answer in it when %s", async (_, send, reason) => {
    const lookup = new UserContactRepository({ client: { send: jest.fn(send) } }).getGuestEmail("guest-1");

    await expect(lookup).rejects.toBeInstanceOf(ContactLookupError);
    await expect(lookup).rejects.toThrow(`GetUserInfo could not be read (${reason})`);
    await expect(lookup).rejects.not.toThrow("jane@example.com");
  });
});
