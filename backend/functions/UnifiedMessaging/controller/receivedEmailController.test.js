import ReceivedEmailController, { isReceivedEmailEvent } from "./receivedEmailController.js";

const RAW = ["From: sam@example.com", "Content-Type: text/plain", "", "See you at 16:00."].join("\r\n");
const record = (id) => ({
  eventSource: "aws:ses",
  ses: {
    mail: { messageId: id, source: "sam@example.com" },
    receipt: { timestamp: "2026-12-15T12:00:00.000Z", recipients: ["abc@reply.example.com"] },
  },
});

const createController = (overrides = {}) => {
  const deps = {
    isEnabled: () => true,
    receivedEmails: { getRawEmail: jest.fn(async () => RAW) },
    replies: { receive: jest.fn(async () => ({ status: "STORED", threadId: "thread-1" })) },
    ...overrides,
  };
  return { controller: new ReceivedEmailController(deps), ...deps };
};

describe("ReceivedEmailController", () => {
  let logged;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    logged.mockRestore();
  });

  test("reads the stored email and hands it to the conversation", async () => {
    const { controller, receivedEmails, replies } = createController();

    await expect(controller.receive({ Records: [record("ses-1")] })).resolves.toEqual([
      { status: "STORED", threadId: "thread-1" },
    ]);

    expect(receivedEmails.getRawEmail).toHaveBeenCalledWith("ses-1");
    expect(replies.receive).toHaveBeenCalledWith(
      expect.objectContaining({ id: "ses-1", from: "sam@example.com", text: "See you at 16:00.\n" })
    );
  });

  test("does not read the email while the switch is off", async () => {
    const { controller, receivedEmails } = createController({ isEnabled: () => false });

    await expect(controller.receive({ Records: [record("ses-1")] })).resolves.toEqual([]);
    expect(receivedEmails.getRawEmail).not.toHaveBeenCalled();
  });

  test("logs a code and throws, so that AWS tries again", async () => {
    const error = Object.assign(new Error("sam@example.com"), { name: "NoSuchKey" });
    const { controller } = createController({ receivedEmails: { getRawEmail: jest.fn().mockRejectedValue(error) } });

    await expect(controller.receive({ Records: [record("ses-1")] })).rejects.toBe(error);

    expect(JSON.parse(logged.mock.calls[0][0])).toEqual({
      event: "GUEST_EMAIL_FAILED",
      emailId: "ses-1",
      code: "NoSuchKey",
    });
  });
});

describe("isReceivedEmailEvent", () => {
  test.each([
    ["an email from SES", { Records: [record("ses-1")] }, true],
    ["an event of another service", { Records: [{ eventSource: "aws:s3" }] }, false],
    [
      "a request from the website with the same text",
      { httpMethod: "POST", path: "/send", Records: [record("x")] },
      false,
    ],
    ["no event", undefined, false],
  ])("handles %s", (_label, event, expected) => {
    expect(isReceivedEmailEvent(event)).toBe(expected);
  });
});
