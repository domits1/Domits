import ReceivedEmailRepository from "./receivedEmailRepository.js";

const createRepository = (location) => {
  const bytes = new Uint8Array([72, 105]);
  const client = { send: jest.fn(async () => ({ Body: { transformToByteArray: async () => bytes } })) };
  return { repository: new ReceivedEmailRepository({ client, readLocation: () => location }), client, bytes };
};

describe("ReceivedEmailRepository", () => {
  test("reads the email that SES stored under its id", async () => {
    const { repository, client, bytes } = createRepository({ bucket: "received-emails", prefix: "inbound/" });

    await expect(repository.getRawEmail("ses-1")).resolves.toBe(bytes);

    expect(client.send.mock.calls[0][0].input).toEqual({ Bucket: "received-emails", Key: "inbound/ses-1" });
  });

  test("throws a clear code when the bucket is not configured", async () => {
    const { repository, client } = createRepository({ bucket: "", prefix: "" });

    await expect(repository.getRawEmail("ses-1")).rejects.toMatchObject({ code: "EMAIL_INBOUND_BUCKET_MISSING" });
    expect(client.send).not.toHaveBeenCalled();
  });
});
