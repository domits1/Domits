import GuestEmailReplyService from "../business/guestEmailReplyService.js";
import { handler } from "../index.js";
import { createReplyAddress } from "../util/emailReplyAddress.js";
import { ANSWER_ABOVE_LINE } from "../util/emailReplyText.js";
import ReceivedEmailController from "./receivedEmailController.js";

const THREAD_ID = "3f2b8c1e-9d47-4a60-8b15-c0de12345678";
const reply = { secret: "test-secret", domain: "reply.example.com" };
const event = {
  Records: [
    {
      eventSource: "aws:ses",
      ses: {
        mail: { messageId: "ses-1", source: "sam@example.com" },
        receipt: {
          timestamp: "2026-12-15T12:00:00.000Z",
          recipients: [createReplyAddress(THREAD_ID, reply)],
          dmarcVerdict: { status: "PASS" },
        },
      },
    },
  ],
};

describe("received email", () => {
  const saved = process.env.EMAIL_CHANNEL_ENABLED;

  afterEach(() => {
    if (saved === undefined) delete process.env.EMAIL_CHANNEL_ENABLED;
    else process.env.EMAIL_CHANNEL_ENABLED = saved;
  });

  test("does nothing while the email channel is switched off", async () => {
    delete process.env.EMAIL_CHANNEL_ENABLED;

    await expect(handler(event)).resolves.toEqual([]);
  });

  test("cannot be sent in through the public API", async () => {
    const response = await handler({ httpMethod: "POST", path: "/default/email", ...event });

    expect(response.statusCode).toBe(404);
  });

  test("goes from a raw email to a message in the right conversation", async () => {
    const raw = [
      "From: Sam <sam@example.com>",
      "Content-Type: text/plain; charset=utf-8",
      "",
      "We arrive at 16:00.",
      "",
      "On Tue, 15 Dec 2026 at 10:00, Domits <info@example.com> wrote:",
      "",
      `> ${ANSWER_ABOVE_LINE}`,
      "> Your host sent you a message:",
    ].join("\r\n");
    const storeMessages = jest.fn(async () => ({ storedInboundMessages: [{ messageId: "message-1", createdAt: 1 }] }));
    const thread = { id: THREAD_ID, platform: "DOMITS", hostId: "host-1", guestId: "guest-1" };
    const controller = new ReceivedEmailController({
      isEnabled: () => true,
      receivedEmails: { getRawEmail: async () => raw },
      replies: new GuestEmailReplyService({
        isEnabled: () => true,
        replyConfig: () => reply,
        threads: { getThreadById: async (id) => (id === THREAD_ID ? thread : null) },
        guestEmails: { getGuestEmail: async () => "sam@example.com" },
        ingestion: { storeMessages },
        publish: async () => {},
        guestMessageNotifier: { notify: async () => {} },
      }),
    });

    await expect(controller.receive(event)).resolves.toEqual([{ status: "STORED", threadId: THREAD_ID }]);

    expect(storeMessages).toHaveBeenCalledWith(thread, [
      expect.objectContaining({ platformMessageId: "ses-1", senderId: "guest-1", content: "We arrive at 16:00." }),
    ]);
  });
});
