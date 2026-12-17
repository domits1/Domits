import HostEmailRepository from "./hostEmailRepository.js";

const payload = (value) => new TextEncoder().encode(JSON.stringify(value));
const createRepository = (response) => {
  const client = { send: jest.fn(async () => response) };
  return { repository: new HostEmailRepository({ client }), client };
};
const user = (attributes) => payload({ statusCode: 200, body: JSON.stringify([{ Attributes: attributes }]) });

describe("HostEmailRepository", () => {
  test("reads the host's email through GetUserInfo", async () => {
    const { repository, client } = createRepository({ Payload: user([{ Name: "email", Value: "host@example.com" }]) });

    await expect(repository.getHostEmail("host-1")).resolves.toBe("host@example.com");
    expect(client.send.mock.calls[0][0].input).toEqual({
      FunctionName: "GetUserInfo",
      Payload: JSON.stringify({ UserId: "host-1" }),
    });
  });

  test.each([
    ["no email", user([])],
    ["no user", payload({ statusCode: 200, body: "[]" })],
  ])("returns null when there is %s", async (_label, Payload) => {
    await expect(createRepository({ Payload }).repository.getHostEmail("host-1")).resolves.toBeNull();
  });

  test.each([
    ["GetUserInfo crashes", { FunctionError: "Unhandled", Payload: payload({ errorMessage: "boom" }) }],
    ["GetUserInfo answers 500", { Payload: payload({ statusCode: 500, body: "{}" }) }],
  ])("throws when %s", async (_label, response) => {
    await expect(createRepository(response).repository.getHostEmail("host-1")).rejects.toMatchObject({
      code: "HOST_EMAIL_LOOKUP_FAILED",
    });
  });

  test("hands the email to EmailNotificationService without waiting for delivery", async () => {
    const { repository, client } = createRepository({});
    const email = { toEmail: "host@example.com", subject: "Subject", body: "Text" };

    await repository.send(email);

    expect(client.send.mock.calls[0][0].input).toEqual({
      FunctionName: "EmailNotificationService",
      InvocationType: "Event",
      Payload: JSON.stringify({ body: email }),
    });
  });

  test("hands over the reply address when there is one", async () => {
    const { repository, client } = createRepository({});
    const email = { toEmail: "sam@example.com", subject: "Subject", body: "Text", replyTo: "abc@reply.example.com" };

    await repository.send(email);

    expect(JSON.parse(client.send.mock.calls[0][0].input.Payload)).toEqual({ body: email });
  });
});
