import { readReplyThreadId } from "../util/emailReplyAddress.js";
import HostMessageNotifier from "./hostMessageNotifier.js";

const THREAD_ID = "3f2b8c1e-9d47-4a60-8b15-c0de12345678";
const CREATED_AT = 1796378400000;
const HOUR = 60 * 60 * 1000;
const reply = { secret: "test-secret", domain: "reply.example.com" };
const message = {
  messageId: "message-1",
  threadId: THREAD_ID,
  guestId: "guest-1",
  bookingId: "booking-1",
  propertyId: "property-1",
  content: "Check-in is from 15:00.",
  attachments: null,
  createdAt: CREATED_AT,
};

const createNotifier = (overrides = {}) => {
  const deps = {
    isEnabled: () => true,
    replyConfig: () => reply,
    messages: { hasOlderUnreadMessage: jest.fn(async () => false) },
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
      messages: { hasOlderUnreadMessage: jest.fn(async () => true) },
    });

    await notifier.notify(message);

    expect(messages.hasOlderUnreadMessage).toHaveBeenCalledWith({
      messageId: "message-1",
      threadId: THREAD_ID,
      recipientId: "guest-1",
      createdAt: CREATED_AT,
      since: CREATED_AT - HOUR,
    });
    expect(emails.send).not.toHaveBeenCalled();
  });

  test("emails every message to a guest without an account, who can only read it there", async () => {
    const { notifier, emails } = createNotifier({ messages: { hasOlderUnreadMessage: jest.fn(async () => true) } });

    await notifier.notify({ ...message, guestId: "dbw-1" });

    expect(emails.send).toHaveBeenCalledTimes(1);
    expect(emails.send.mock.calls[0][0].body).not.toContain("guestdashboard");
  });

  test("says that there is an attachment, because the email does not contain it", async () => {
    const { notifier, emails } = createNotifier();

    await notifier.notify({ ...message, content: "", attachments: JSON.stringify([{ url: "https://x/photo.jpg" }]) });

    const [{ body }] = emails.send.mock.calls[0];
    expect(body).toContain("Your host sent an attachment.");
    expect(body).not.toContain("https://x/photo.jpg");
  });

  test("sends a general subject without a property name", async () => {
    const { notifier, emails } = createNotifier({ bookings: { getPropertyTitle: async () => null } });

    await notifier.notify(message);

    expect(emails.send.mock.calls[0][0].subject).toBe("New message from your host");
  });

  test("does nothing when it is switched off", async () => {
    const { notifier, messages, emails } = createNotifier({ isEnabled: () => false });

    await notifier.notify(message);

    expect(messages.hasOlderUnreadMessage).not.toHaveBeenCalled();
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
