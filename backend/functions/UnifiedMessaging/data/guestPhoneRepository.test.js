import GuestPhoneRepository from "./guestPhoneRepository.js";

const payload = (value) => new TextEncoder().encode(JSON.stringify(value));
const createRepository = (response) => {
  const client = { send: jest.fn(async () => response) };
  return { repository: new GuestPhoneRepository({ client }), client };
};
const user = (attributes) => payload({ statusCode: 200, body: JSON.stringify([{ Attributes: attributes }]) });

describe("GuestPhoneRepository", () => {
  test("reads the phone number on the guest's profile through GetUserInfo", async () => {
    const { repository, client } = createRepository({
      Payload: user([
        { Name: "email", Value: "guest@example.com" },
        { Name: "phone_number", Value: "+31612345678" },
      ]),
    });

    await expect(repository.getGuestPhone("guest-1")).resolves.toBe("+31612345678");
    expect(client.send.mock.calls[0][0].input).toEqual({
      FunctionName: "GetUserInfo",
      Payload: JSON.stringify({ UserId: "guest-1" }),
    });
  });

  test("returns null when the guest has no phone number", async () => {
    const { repository } = createRepository({ Payload: user([{ Name: "email", Value: "guest@example.com" }]) });

    await expect(repository.getGuestPhone("guest-1")).resolves.toBeNull();
  });

  test("throws when GetUserInfo fails", async () => {
    const { repository } = createRepository({ Payload: payload({ statusCode: 500, body: "{}" }) });

    await expect(repository.getGuestPhone("guest-1")).rejects.toMatchObject({ code: "GUEST_PHONE_LOOKUP_FAILED" });
  });

  test("keeps the AWS error when the Lambda may not call GetUserInfo, so the log shows the reason", async () => {
    const { repository, client } = createRepository();
    client.send.mockRejectedValue(Object.assign(new Error("Not authorized"), { name: "AccessDeniedException" }));

    const error = await repository.getGuestPhone("guest-1").catch((caught) => caught);

    expect(error.name).toBe("AccessDeniedException");
    expect(error.code).toBeUndefined();
  });
});
