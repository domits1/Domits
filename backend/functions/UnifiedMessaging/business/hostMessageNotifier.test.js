import { readReplyThreadId } from "../util/emailReplyAddress.js";
import HostMessageNotifier from "./hostMessageNotifier.js";

const THREAD_ID = "3f2b8c1e-9d47-4a60-8b15-c0de12345678";
const CREATED_AT = 1796378400000;
const HOUR = 60 * 60 * 1000;
const reply = { secret: "test-secret", domain: "reply.example.com" };
const thread = {
  id: THREAD_ID,
  hostId: "host-1",
  guestId: "guest-1",
  bookingId: "booking-1",
  propertyId: "property-1",
};
const message = {
  messageId: "message-1",
  threadId: THREAD_ID,
  recipientId: "guest-1",
  content: "Check-in is from 15:00.",
  attachments: null,
  createdAt: CREATED_AT,
};

const createMessages = (patch = {}) => ({
  hasUnreadEmailedMessage: jest.fn(async () => false),
  getLatestIncomingMessage: jest.fn(async () => null),
  markEmailed: jest.fn(async () => {}),
  ...patch,
});

const createNotifier = (overrides = {}) => {
  const deps = {
    isEnabled: () => true,
    replyConfig: () => reply,
    messages: createMessages(),
    threads: { getThreadById: jest.fn(async () => thread) },
    bookings: { getPropertyTitle: jest.fn(async () => "Villa Sol") },
    guestEmails: { getGuestEmail: jest.fn(async () => "sam@example.com") },
    emails: { send: jest.fn(async () => {}) },
    ...overrides,
  };
  return { notifier: new HostMessageNotifier(deps), ...deps };
};

describe("HostMessageNotifier", () => {
  let logged;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    logged.mockRestore();
  });

  test("emails the guest the message, with a reply address that leads back to the conversation", async () => {
    const { notifier, guestEmails, emails } = createNotifier();

    await notifier.notify(message);

    expect(guestEmails.getGuestEmail).toHaveBeenCalledWith({ guestId: "guest-1", bookingId: "booking-1" });
    expect(emails.send).toHaveBeenCalledTimes(1);
    const [{ toEmail, subject, body, replyTo }] = emails.send.mock.calls[0];
    expect(toEmail).toBe("sam@example.com");
    expect(subject).toBe("New message about Villa Sol");
    expect(body.startsWith("--- Write your answer above this line ---")).toBe(true);
    expect(body).toContain("Check-in is from 15:00.");
    expect(body).toContain("https://www.domits.com/guestdashboard/messages");
    expect(readReplyThreadId(replyTo, reply)).toBe(THREAD_ID);
  });

  test("sends one email per hour to a guest with an account while messages are unread", async () => {
    const { notifier, messages, emails } = createNotifier({
      messages: createMessages({ hasUnreadEmailedMessage: jest.fn(async () => true) }),
    });

    await notifier.notify(message);

    expect(messages.hasUnreadEmailedMessage).toHaveBeenCalledWith({
      threadId: THREAD_ID,
      recipientId: "guest-1",
      since: CREATED_AT - HOUR,
    });
    expect(emails.send).not.toHaveBeenCalled();
    expect(messages.markEmailed).not.toHaveBeenCalled();
  });

  test("remembers which message was emailed, only after the email was sent", async () => {
    const { notifier, messages, emails } = createNotifier();

    await notifier.notify(message);

    expect(messages.markEmailed).toHaveBeenCalledWith("message-1");
    expect(emails.send.mock.invocationCallOrder[0]).toBeLessThan(messages.markEmailed.mock.invocationCallOrder[0]);
  });

  test("does not count a failed email, so the next message is emailed", async () => {
    const { notifier, messages } = createNotifier({ emails: { send: jest.fn().mockRejectedValue(new Error("down")) } });

    await notifier.notify(message);

    expect(messages.markEmailed).not.toHaveBeenCalled();
  });

  test("uses the guest and the booking of the stored conversation", async () => {
    const { notifier, threads, guestEmails } = createNotifier();

    await notifier.notify({ ...message, guestId: "somebody", bookingId: "other-booking" });

    expect(threads.getThreadById).toHaveBeenCalledWith(THREAD_ID);
    expect(guestEmails.getGuestEmail).toHaveBeenCalledWith({ guestId: "guest-1", bookingId: "booking-1" });
  });

  test("emails a guest without a booking who wrote to the host before", async () => {
    const { notifier, messages, emails } = createNotifier({
      threads: { getThreadById: async () => ({ ...thread, bookingId: null }) },
      messages: createMessages({ getLatestIncomingMessage: jest.fn(async () => ({ id: "question-1" })) }),
    });

    await notifier.notify(message);

    expect(messages.getLatestIncomingMessage).toHaveBeenCalledWith(THREAD_ID, "host-1");
    expect(emails.send).toHaveBeenCalledTimes(1);
  });

  test("emails every message to a guest without an account, who can only read it there", async () => {
    const { notifier, emails } = createNotifier({
      messages: createMessages({ hasUnreadEmailedMessage: jest.fn(async () => true) }),
      threads: { getThreadById: async () => ({ ...thread, guestId: "dbw-1" }) },
    });

    await notifier.notify({ ...message, recipientId: "dbw-1" });

    expect(emails.send).toHaveBeenCalledTimes(1);
    expect(emails.send.mock.calls[0][0].body).not.toContain("guestdashboard");
  });

  test("says that there is an attachment, because the email does not contain it", async () => {
    const { notifier, emails } = createNotifier();

    await notifier.notify({ ...message, content: "", attachments: JSON.stringify([{ url: "https://x/photo.jpg" }]) });

    const [{ body }] = emails.send.mock.calls[0];
    expect(body).toContain("Your host sent an attachment. Open the conversation in Domits to see it.");
    expect(body).not.toContain("https://x/photo.jpg");
  });

  test("tells a guest without an account to ask for the attachment, because they cannot open it", async () => {
    const { notifier, emails } = createNotifier({
      threads: { getThreadById: async () => ({ ...thread, guestId: "dbw-1" }) },
    });

    await notifier.notify({ ...message, recipientId: "dbw-1", attachments: [{ url: "https://x/photo.jpg" }] });

    expect(emails.send.mock.calls[0][0].body).toContain("Ask your host to send it in another way.");
  });

  test.each([
    ["without a property name", async () => null],
    ["when the property cannot be read", jest.fn().mockRejectedValue(new Error("db"))],
  ])("sends a general subject %s", async (_label, getPropertyTitle) => {
    const { notifier, emails } = createNotifier({ bookings: { getPropertyTitle } });

    await notifier.notify(message);

    expect(emails.send.mock.calls[0][0].subject).toBe("New message from your host");
  });

  test("does nothing when it is switched off", async () => {
    const { notifier, threads, emails } = createNotifier({ isEnabled: () => false });

    await notifier.notify(message);

    expect(threads.getThreadById).not.toHaveBeenCalled();
    expect(emails.send).not.toHaveBeenCalled();
  });

  test.each([
    ["the guest has no email", { guestEmails: { getGuestEmail: async () => null } }, "GUEST_EMAIL_MISSING"],
    ["the secret is missing", { replyConfig: () => ({ ...reply, secret: "" }) }, "EMAIL_REPLY_ADDRESS"],
    [
      "sending fails",
      {
        emails: {
          send: jest.fn(async () => {
            throw Object.assign(new Error("sam@example.com"), { name: "AccessDeniedException" });
          }),
        },
      },
      "AccessDeniedException",
    ],
    [
      "the recipient is not the guest of the conversation",
      { threads: { getThreadById: async () => ({ ...thread, guestId: "guest-2" }) } },
      "RECIPIENT_IS_NOT_THE_GUEST",
    ],
    ["the conversation is gone", { threads: { getThreadById: async () => null } }, "RECIPIENT_IS_NOT_THE_GUEST"],
    [
      "there is no booking and the guest never wrote",
      { threads: { getThreadById: async () => ({ ...thread, bookingId: null }) } },
      "NO_CONTACT_WITH_GUEST",
    ],
  ])("never fails the message and logs no email address when %s", async (_label, overrides, code) => {
    const { notifier } = createNotifier(overrides);

    await expect(notifier.notify(message)).resolves.toBeUndefined();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logged.mock.calls[0][0])).toEqual({
      event: "HOST_MESSAGE_EMAIL_FAILED",
      messageId: "message-1",
      code,
    });
  });

  test("stops waiting after 3 seconds", async () => {
    jest.useFakeTimers();
    const { notifier } = createNotifier({ guestEmails: { getGuestEmail: () => new Promise(() => {}) } });

    const done = notifier.notify(message);
    await jest.advanceTimersByTimeAsync(3000);
    await done;

    expect(JSON.parse(logged.mock.calls[0][0])).toMatchObject({ code: "NOTIFICATION_TIMEOUT" });
  });
});
