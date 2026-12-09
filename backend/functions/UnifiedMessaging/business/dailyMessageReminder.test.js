import DailyMessageReminder from "./dailyMessageReminder.js";

const NOW = 1796457600000;

const conversation = (hostId, threadId, unread, platform = "DOMITS", bookingId = null) => ({
  hostId,
  threadId,
  platform,
  bookingId,
  unread,
});

const createReminder = (overrides = {}) => {
  const deps = {
    isEnabled: () => true,
    now: () => NOW,
    messages: { findUnreadGuestConversations: jest.fn(async () => []) },
    settings: { findForHost: jest.fn(async () => ({ matrixRow: null, channelRow: null })) },
    channels: { listForHost: jest.fn(async () => []) },
    bookings: { findBookingDetailsForHostBookings: jest.fn(async () => ({})) },
    emails: { getHostEmail: jest.fn(async (hostId) => `${hostId}@example.com`), send: jest.fn(async () => {}) },
    ...overrides,
  };
  return { reminder: new DailyMessageReminder(deps), ...deps };
};

const withConversations = (rows) => ({ findUnreadGuestConversations: jest.fn(async () => rows) });

describe("DailyMessageReminder", () => {
  let logged;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => {});
    jest.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  test("does nothing while the switch is off", async () => {
    const { reminder, messages, emails } = createReminder({ isEnabled: () => false });

    await expect(reminder.run()).resolves.toEqual({ hosts: 0, emailed: 0, failed: 0, notReached: 0 });

    expect(messages.findUnreadGuestConversations).not.toHaveBeenCalled();
    expect(emails.send).not.toHaveBeenCalled();
  });

  test("is off unless DAILY_MESSAGE_REMINDER_ENABLED is exactly true", async () => {
    const { isEnabled, ...deps } = createReminder();
    const saved = process.env.DAILY_MESSAGE_REMINDER_ENABLED;
    const reminder = new DailyMessageReminder(deps);

    for (const value of [undefined, "false", "1", "TRUE"]) {
      if (value === undefined) delete process.env.DAILY_MESSAGE_REMINDER_ENABLED;
      else process.env.DAILY_MESSAGE_REMINDER_ENABLED = value;
      await reminder.run();
    }
    expect(deps.messages.findUnreadGuestConversations).not.toHaveBeenCalled();

    process.env.DAILY_MESSAGE_REMINDER_ENABLED = "true";
    await reminder.run();
    expect(deps.messages.findUnreadGuestConversations).toHaveBeenCalledTimes(1);

    if (saved === undefined) delete process.env.DAILY_MESSAGE_REMINDER_ENABLED;
    else process.env.DAILY_MESSAGE_REMINDER_ENABLED = saved;
  });

  test("looks at yesterday in Amsterdam only, so a message is in one reminder at most", async () => {
    const { reminder, messages } = createReminder();

    await reminder.run();

    expect(messages.findUnreadGuestConversations).toHaveBeenCalledWith({
      since: new Date("2026-12-03T23:00:00Z").getTime(),
      until: new Date("2026-12-04T23:00:00Z").getTime(),
    });
  });

  test("sends each host one email with their counts and a link to the inbox", async () => {
    const { reminder, emails } = createReminder({
      messages: withConversations([
        conversation("host-1", "thread-1", 2),
        conversation("host-1", "thread-2", 1, "WHATSAPP"),
        conversation("host-2", "thread-3", 1),
      ]),
    });

    await expect(reminder.run()).resolves.toEqual({ hosts: 2, emailed: 2, failed: 0, notReached: 0 });

    expect(emails.send).toHaveBeenCalledTimes(2);
    const hostOne = emails.send.mock.calls.find(([email]) => email.toEmail === "host-1@example.com")[0];
    expect(hostOne.subject).toBe("You have unanswered guest messages");
    expect(hostOne.body).toContain("3 unread guest messages in 2 conversations");
    expect(hostOne.body).toContain("https://www.domits.com/hostdashboard/messages");
    expect(hostOne.body).toContain("https://www.domits.com/hostdashboard/settings/communication-preferences");
    const hostTwo = emails.send.mock.calls.find(([email]) => email.toEmail === "host-2@example.com")[0];
    expect(hostTwo.body).toContain("1 unread guest message in 1 conversation");
  });

  test("sends nothing to a host who switched the reminder off", async () => {
    const off = { preferences: JSON.stringify({ manager_unanswered_message: { email: false } }) };
    const { reminder, emails } = createReminder({
      messages: withConversations([conversation("host-1", "thread-1", 1)]),
      settings: { findForHost: async () => ({ matrixRow: off, channelRow: null }) },
    });

    await expect(reminder.run()).resolves.toEqual({ hosts: 1, emailed: 0, failed: 0, notReached: 0 });

    expect(emails.getHostEmail).not.toHaveBeenCalled();
  });

  test("leaves out conversations on channels the host hid in the inbox", async () => {
    const bookings = {
      findBookingDetailsForHostBookings: jest.fn(async () => ({
        "booking-1": { bookingSource: "Booking.com" },
        "booking-2": { bookingSource: "Airbnb" },
      })),
    };
    const { reminder, emails } = createReminder({
      messages: withConversations([
        conversation("host-1", "thread-1", 4, "CHANNEX", "booking-1"),
        conversation("host-1", "thread-2", 1, "CHANNEX", "booking-2"),
        conversation("host-1", "thread-3", 5, "WHATSAPP"),
      ]),
      channels: {
        listForHost: async () => [
          { platform: "BOOKING_COM", enabled: false },
          { platform: "WHATSAPP", enabled: false },
        ],
      },
      bookings,
    });

    await reminder.run();

    expect(bookings.findBookingDetailsForHostBookings).toHaveBeenCalledWith({
      hostId: "host-1",
      bookingIds: ["booking-1", "booking-2"],
    });
    expect(emails.send.mock.calls[0][0].body).toContain("1 unread guest message in 1 conversation");
  });

  test("sends nothing when every conversation is on a hidden channel", async () => {
    const { reminder, emails } = createReminder({
      messages: withConversations([conversation("host-1", "thread-1", 1, "WHATSAPP")]),
      channels: { listForHost: async () => [{ platform: "WHATSAPP", enabled: false }] },
    });

    await expect(reminder.run()).resolves.toEqual({ hosts: 1, emailed: 0, failed: 0, notReached: 0 });

    expect(emails.send).not.toHaveBeenCalled();
  });

  test("a failure for one host is logged with ids only and the other hosts still get their email", async () => {
    const { reminder, emails } = createReminder({
      messages: withConversations([conversation("host-1", "thread-1", 1), conversation("host-2", "thread-2", 1)]),
      emails: {
        getHostEmail: async (hostId) => (hostId === "host-1" ? null : "host-2@example.com"),
        send: jest.fn(async () => {}),
      },
    });

    await expect(reminder.run()).resolves.toEqual({ hosts: 2, emailed: 1, failed: 1, notReached: 0 });

    expect(emails.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logged.mock.calls[0][0])).toEqual({
      event: "DAILY_MESSAGE_REMINDER_FAILED",
      hostId: "host-1",
      code: "HOST_EMAIL_MISSING",
    });
  });

  test("handles hosts a few at a time", async () => {
    let running = 0;
    let most = 0;
    const rows = Array.from({ length: 12 }, (_, index) => conversation(`host-${index}`, `thread-${index}`, 1));
    const { reminder } = createReminder({
      messages: withConversations(rows),
      emails: {
        getHostEmail: async (hostId) => {
          running += 1;
          most = Math.max(most, running);
          await new Promise((resolve) => setImmediate(resolve));
          running -= 1;
          return `${hostId}@example.com`;
        },
        send: async () => {},
      },
    });

    await expect(reminder.run()).resolves.toEqual({ hosts: 12, emailed: 12, failed: 0, notReached: 0 });

    expect(most).toBeLessThanOrEqual(5);
    expect(most).toBeGreaterThan(1);
  });

  test("stops before the Lambda runs out of time, so a retry cannot email a host twice", async () => {
    const rows = Array.from({ length: 12 }, (_, index) => conversation(`host-${index}`, `thread-${index}`, 1));
    const timeLeft = jest.fn().mockReturnValueOnce(60000).mockReturnValueOnce(15000).mockReturnValue(14999);
    const { reminder, emails } = createReminder({ messages: withConversations(rows) });

    await expect(reminder.run({ timeLeft })).resolves.toEqual({ hosts: 12, emailed: 10, failed: 0, notReached: 2 });

    expect(emails.send).toHaveBeenCalledTimes(10);
  });

  test("gives up on a host after ten seconds, so one slow lookup cannot run the Lambda out of time", async () => {
    jest.useFakeTimers();
    const { reminder, emails } = createReminder({
      messages: withConversations([conversation("host-1", "thread-1", 1), conversation("host-2", "thread-2", 1)]),
      emails: {
        getHostEmail: (hostId) => (hostId === "host-1" ? new Promise(() => {}) : Promise.resolve("host-2@example.com")),
        send: jest.fn(async () => {}),
      },
    });

    const done = reminder.run();
    await jest.advanceTimersByTimeAsync(10000);

    await expect(done).resolves.toEqual({ hosts: 2, emailed: 1, failed: 1, notReached: 0 });
    expect(emails.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logged.mock.calls[0][0])).toEqual({
      event: "DAILY_MESSAGE_REMINDER_TIMED_OUT",
      hostId: "host-1",
    });
    jest.useRealTimers();
  });
});
