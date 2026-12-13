import GuestMessageNotifier from "./guestMessageNotifier.js";

const CREATED_AT = 1796378400000;
const HOUR = 60 * 60 * 1000;
const message = {
  messageId: "message-1",
  threadId: "thread-1",
  hostId: "host-1",
  propertyId: "property-1",
  createdAt: CREATED_AT,
};

const createNotifier = (overrides = {}) => {
  const deps = {
    isEnabled: () => true,
    messages: { hasOlderUnreadMessage: jest.fn(async () => false) },
    settings: { findForHost: jest.fn(async () => ({ matrixRow: null, channelRow: null })) },
    bookings: { getPropertyTitle: jest.fn(async () => "Villa Sol") },
    emails: { getHostEmail: jest.fn(async () => "host@example.com"), send: jest.fn(async () => {}) },
    channels: { listForHost: jest.fn(async () => []) },
    threads: { getThreadById: jest.fn(async () => ({ id: "thread-1", platform: "DOMITS", bookingId: null })) },
    ...overrides,
  };
  return { notifier: new GuestMessageNotifier(deps), ...deps };
};

describe("GuestMessageNotifier", () => {
  let logged;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.useRealTimers();
    logged.mockRestore();
  });

  test("emails the host the property name and a link to the inbox", async () => {
    const { notifier, messages, emails } = createNotifier();

    await notifier.notify(message);

    expect(messages.hasOlderUnreadMessage).toHaveBeenCalledWith({
      messageId: "message-1",
      threadId: "thread-1",
      recipientId: "host-1",
      createdAt: CREATED_AT,
      since: CREATED_AT - HOUR,
    });
    expect(emails.getHostEmail).toHaveBeenCalledWith("host-1");
    expect(emails.send).toHaveBeenCalledTimes(1);
    const [{ toEmail, subject, body }] = emails.send.mock.calls[0];
    expect(toEmail).toBe("host@example.com");
    expect(subject).toBe("New guest message about Villa Sol");
    expect(body).toContain('A guest sent you a message about "Villa Sol".');
    expect(body).toContain("https://www.domits.com/hostdashboard/messages");
    expect(body).toContain("https://www.domits.com/hostdashboard/settings/communication-preferences");
  });

  test.each([null, "", "  "])("sends a general text when the property name is %p", async (title) => {
    const { notifier, emails } = createNotifier({ bookings: { getPropertyTitle: async () => title } });

    await notifier.notify(message);

    const [{ subject, body }] = emails.send.mock.calls[0];
    expect(subject).toBe("New guest message");
    expect(body).toContain("A guest sent you a message.");
  });

  test("keeps the subject on one line and short", async () => {
    const { notifier, emails } = createNotifier({
      bookings: { getPropertyTitle: async () => `Villa\r\nBcc: x ${"a".repeat(200)}` },
    });

    await notifier.notify(message);

    const [{ subject }] = emails.send.mock.calls[0];
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject.length).toBeLessThanOrEqual("New guest message about ".length + 80);
  });

  test("does nothing while the switch is off", async () => {
    const { notifier, messages, settings, emails } = createNotifier({ isEnabled: () => false });

    await notifier.notify(message);

    expect(messages.hasOlderUnreadMessage).not.toHaveBeenCalled();
    expect(settings.findForHost).not.toHaveBeenCalled();
    expect(emails.send).not.toHaveBeenCalled();
  });

  test("is off unless GUEST_MESSAGE_EMAIL_ENABLED is exactly true", async () => {
    const { isEnabled, ...deps } = createNotifier();
    const saved = process.env.GUEST_MESSAGE_EMAIL_ENABLED;
    const notifier = new GuestMessageNotifier(deps);

    for (const value of [undefined, "false", "1", "TRUE"]) {
      if (value === undefined) delete process.env.GUEST_MESSAGE_EMAIL_ENABLED;
      else process.env.GUEST_MESSAGE_EMAIL_ENABLED = value;
      await notifier.notify(message);
    }
    expect(deps.emails.send).not.toHaveBeenCalled();

    process.env.GUEST_MESSAGE_EMAIL_ENABLED = "true";
    await notifier.notify(message);
    expect(deps.emails.send).toHaveBeenCalledTimes(1);

    if (saved === undefined) delete process.env.GUEST_MESSAGE_EMAIL_ENABLED;
    else process.env.GUEST_MESSAGE_EMAIL_ENABLED = saved;
  });

  test("sends one email for several unread messages in a row", async () => {
    const { notifier, emails } = createNotifier({ messages: { hasOlderUnreadMessage: async () => true } });

    await notifier.notify(message);

    expect(emails.getHostEmail).not.toHaveBeenCalled();
    expect(emails.send).not.toHaveBeenCalled();
  });

  test("sends nothing when the host switched the email off", async () => {
    const { notifier, emails } = createNotifier({
      settings: { findForHost: async () => ({ matrixRow: null, channelRow: { messages_email: false } }) },
    });

    await notifier.notify(message);

    expect(emails.getHostEmail).not.toHaveBeenCalled();
    expect(emails.send).not.toHaveBeenCalled();
  });

  describe("channels the host hid in the inbox", () => {
    const hostHid = (platforms) => ({
      listForHost: jest.fn(async () => platforms.map((platform) => ({ platform, enabled: false }))),
    });
    const thread = (platform, bookingId = null) => ({
      getThreadById: jest.fn(async () => ({ id: "thread-1", platform, bookingId })),
    });
    const bookedOn = (bookingSource) => ({
      getPropertyTitle: async () => "Villa Sol",
      findBookingDetailsForHostBookings: jest.fn(async ({ bookingIds }) => ({
        [bookingIds[0]]: { guestName: "Ana", bookingSource },
      })),
    });

    test("does not read the thread when the host hid nothing", async () => {
      const { notifier, threads, emails } = createNotifier();

      await notifier.notify(message);

      expect(threads.getThreadById).not.toHaveBeenCalled();
      expect(emails.send).toHaveBeenCalledTimes(1);
    });

    test("sends nothing for a WhatsApp message when WhatsApp is hidden", async () => {
      const { notifier, emails } = createNotifier({ channels: hostHid(["WHATSAPP"]), threads: thread("WHATSAPP") });

      await notifier.notify(message);

      expect(emails.send).not.toHaveBeenCalled();
    });

    test("still emails a Domits message when other channels are hidden", async () => {
      const { notifier, emails } = createNotifier({
        channels: hostHid(["WHATSAPP", "CHANNEX"]),
        threads: thread("DOMITS"),
      });

      await notifier.notify(message);

      expect(emails.send).toHaveBeenCalledTimes(1);
    });

    test("sends nothing for a Booking.com guest when Booking.com is hidden", async () => {
      const bookings = bookedOn("Booking.com");
      const { notifier, emails } = createNotifier({
        channels: hostHid(["BOOKING_COM"]),
        threads: thread("CHANNEX", "booking-9"),
        bookings,
      });

      await notifier.notify(message);

      expect(bookings.findBookingDetailsForHostBookings).toHaveBeenCalledWith({
        hostId: "host-1",
        bookingIds: ["booking-9"],
      });
      expect(emails.send).not.toHaveBeenCalled();
    });

    test("emails an Airbnb guest when only Booking.com is hidden", async () => {
      const { notifier, emails } = createNotifier({
        channels: hostHid(["BOOKING_COM"]),
        threads: thread("CHANNEX", "booking-9"),
        bookings: bookedOn("Airbnb"),
      });

      await notifier.notify(message);

      expect(emails.send).toHaveBeenCalledTimes(1);
    });

    test("treats a Channex thread without a booking like the inbox does", async () => {
      const someHidden = createNotifier({ channels: hostHid(["BOOKING_COM"]), threads: thread("CHANNEX") });
      const allHidden = createNotifier({ channels: hostHid(["CHANNEX"]), threads: thread("CHANNEX") });

      await someHidden.notifier.notify(message);
      await allHidden.notifier.notify(message);

      expect(someHidden.emails.send).toHaveBeenCalledTimes(1);
      expect(allHidden.emails.send).not.toHaveBeenCalled();
    });
  });

  test.each([
    ["the inbox channels cannot be read", { channels: { listForHost: async () => Promise.reject(new Error("db")) } }],
    ["the setting cannot be read", { settings: { findForHost: async () => Promise.reject(new Error("host@example.com")) } }],
    ["the host has no email", { emails: { getHostEmail: async () => null, send: jest.fn() } }],
  ])("sends nothing and only logs ids when %s", async (_label, overrides) => {
    const { notifier, emails } = createNotifier(overrides);

    await expect(notifier.notify(message)).resolves.toBeUndefined();

    expect(emails.send).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logged.mock.calls[0][0])).toMatchObject({
      event: "GUEST_MESSAGE_EMAIL_FAILED",
      messageId: "message-1",
    });
    expect(logged.mock.calls[0][0]).not.toContain("host@example.com");
  });

  test("stops waiting after three seconds", async () => {
    jest.useFakeTimers();
    const { notifier } = createNotifier({ emails: { getHostEmail: () => new Promise(() => {}), send: jest.fn() } });

    const done = notifier.notify(message);
    await jest.advanceTimersByTimeAsync(3000);
    await done;

    expect(JSON.parse(logged.mock.calls[0][0])).toEqual({
      event: "GUEST_MESSAGE_EMAIL_TIMED_OUT",
      messageId: "message-1",
    });
  });
});
