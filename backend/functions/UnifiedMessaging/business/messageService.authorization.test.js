const mockMessageRepository = {
  createMessage: jest.fn(),
  getMessagesByThreadId: jest.fn(),
  markThreadMessagesRead: jest.fn(),
  getUnreadCountsForThreads: jest.fn(),
  getLatestIncomingMessage: jest.fn(),
  markMessageUnread: jest.fn(),
};
const mockThreadRepository = {
  createThread: jest.fn(),
  findThread: jest.fn(),
  findThreadByBookingId: jest.fn(),
  getThreadById: jest.fn(),
  getThreadsForUser: jest.fn(),
  updateThreadActivity: jest.fn(),
  updateThreadStatus: jest.fn(),
  upsertExternalThread: jest.fn(),
};
const mockBookingRepository = {
  getBookingById: jest.fn(),
  findBookingsForGuestHost: jest.fn(),
  findBookingsForGuestHostProperty: jest.fn(),
  hostOwnsProperty: jest.fn(),
  findBookingDetailsForHostBookings: jest.fn(),
};
const mockIntegrationAccountRepository = {
  getById: jest.fn(),
};
const mockInboxChannelPreferences = { listForHost: jest.fn() };
const mockWhatsAppAdapterInstance = { sendMessage: jest.fn() };
const mockChannexAdapterInstance = { sendMessage: jest.fn() };

jest.mock("../data/messageRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockMessageRepository),
}));

jest.mock("../data/threadRepository.js", () => ({
  __esModule: true,
  isDomitsBookingThreadUniqueError: jest.fn((error) => error?.code === "23505"),
  default: jest.fn().mockImplementation(() => mockThreadRepository),
}));

jest.mock("../data/bookingRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockBookingRepository),
}));

jest.mock("../data/inboxChannelPreferenceRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockInboxChannelPreferences),
}));

jest.mock("./whatsappProviderAdapter.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockWhatsAppAdapterInstance),
}));

jest.mock("./channexProviderAdapter.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockChannexAdapterInstance),
}));

jest.mock("../.shared/integrations/repositories/integrationAccountRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockIntegrationAccountRepository),
}));

const MessageService = require("./messageService.js").default;

const guestAuth = { userId: "guest-1", isGuest: true, isHost: false };
const hostAuth = { userId: "host-1", isGuest: false, isHost: true };

const thread = (patch = {}) => ({
  id: "thread-1",
  hostId: "host-1",
  guestId: "guest-1",
  propertyId: "property-1",
  platform: "DOMITS",
  ...patch,
});

const booking = (patch = {}) => ({
  id: "booking-1",
  guestid: "guest-1",
  hostid: "host-1",
  property_id: "property-1",
  ...patch,
});

const channexThreadWithBooking = () =>
  thread({ id: "channex-thread", bookingId: "booking-1", guestId: "CHANNEX_GUEST:channex-booking-1", platform: "CHANNEX" });

const mockBookingDetailsForBooking1 = () =>
  mockBookingRepository.findBookingDetailsForHostBookings.mockResolvedValue({
    "booking-1": { guestName: "Tst Domits", bookingSource: "BookingCom" },
  });

const expectOnlyChannexThreadEnriched = (result) => {
  expect(result.response).toEqual([
    expect.objectContaining({ id: "channex-thread", guestName: "Tst Domits", bookingSource: "BookingCom" }),
    expect.any(Object),
    expect.any(Object),
  ]);
  for (const other of result.response.slice(1)) {
    expect(other).not.toHaveProperty("guestName");
    expect(other).not.toHaveProperty("bookingSource");
  }
};

describe("MessageService authorization and booking scoping", () => {
  let service;

  beforeEach(() => {
    jest.clearAllMocks();
    mockThreadRepository.updateThreadActivity.mockResolvedValue(undefined);
    mockMessageRepository.getUnreadCountsForThreads.mockResolvedValue({});
    mockInboxChannelPreferences.listForHost.mockResolvedValue([]);
    service = new MessageService();
  });

  test("allows a guest to read messages only when the booking matches the thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: "booking-1" }));
    mockBookingRepository.getBookingById.mockResolvedValue(booking());
    mockMessageRepository.getMessagesByThreadId.mockResolvedValue([{ id: "message-1" }]);

    const result = await service.getMessages("thread-1", guestAuth);

    expect(result).toEqual({ statusCode: 200, response: [{ id: "message-1" }] });
    expect(mockBookingRepository.getBookingById).toHaveBeenCalledWith("booking-1");
    expect(mockMessageRepository.getMessagesByThreadId).toHaveBeenCalledWith("thread-1");
  });

  test("rejects a guest when the booking does not belong to the authenticated guest", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: "booking-1" }));
    mockBookingRepository.getBookingById.mockResolvedValue(booking({ guestid: "other-guest" }));

    await expect(service.getMessages("thread-1", guestAuth)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockMessageRepository.getMessagesByThreadId).not.toHaveBeenCalled();
  });

  test("allows legacy guest threads only when a matching reservation exists", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, platform: "WHATSAPP" }));
    mockBookingRepository.findBookingsForGuestHostProperty.mockResolvedValue([booking()]);
    mockMessageRepository.getMessagesByThreadId.mockResolvedValue([]);

    const result = await service.getMessages("thread-1", guestAuth);

    expect(result.response).toEqual([]);
    expect(mockBookingRepository.findBookingsForGuestHostProperty).toHaveBeenCalledWith({
      guestId: "guest-1",
      hostId: "host-1",
      propertyId: "property-1",
    });
  });

  test("allows legacy guest threads without propertyId when exactly one host reservation exists", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, propertyId: null }));
    mockBookingRepository.findBookingsForGuestHost.mockResolvedValue([booking()]);
    mockMessageRepository.getMessagesByThreadId.mockResolvedValue([{ id: "message-legacy-1" }]);

    const result = await service.getMessages("thread-1", guestAuth);

    expect(result).toEqual({ statusCode: 200, response: [{ id: "message-legacy-1" }] });
    expect(mockBookingRepository.findBookingsForGuestHost).toHaveBeenCalledWith({
      guestId: "guest-1",
      hostId: "host-1",
    });
    expect(mockMessageRepository.getMessagesByThreadId).toHaveBeenCalledWith("thread-1");
  });

  test("rejects legacy guest threads when no matching reservation exists", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, platform: "WHATSAPP" }));
    mockBookingRepository.findBookingsForGuestHostProperty.mockResolvedValue([]);

    await expect(service.getMessages("thread-1", guestAuth)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockMessageRepository.getMessagesByThreadId).not.toHaveBeenCalled();
  });

  test("rejects ambiguous legacy guest threads with multiple matching reservations", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, platform: "WHATSAPP" }));
    mockBookingRepository.findBookingsForGuestHostProperty.mockResolvedValue([
      booking({ id: "booking-1" }),
      booking({ id: "booking-2" }),
    ]);

    await expect(service.getMessages("thread-1", guestAuth)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockMessageRepository.getMessagesByThreadId).not.toHaveBeenCalled();
  });

  test("rejects ambiguous legacy guest threads without propertyId", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, propertyId: null }));
    mockBookingRepository.findBookingsForGuestHost.mockResolvedValue([
      booking({ id: "booking-1", property_id: "property-1" }),
      booking({ id: "booking-2", property_id: "property-2" }),
    ]);

    await expect(service.getMessages("thread-1", guestAuth)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockMessageRepository.getMessagesByThreadId).not.toHaveBeenCalled();
  });

  test("guest sees own DOMITS pre-booking thread in /threads", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      thread({ id: "pre-booking-thread", bookingId: null, propertyId: "property-1", platform: "DOMITS" }),
    ]);

    const result = await service.getThreads(guestAuth);

    expect(result.response).toEqual([expect.objectContaining({ id: "pre-booking-thread", bookingId: null })]);
    expect(mockBookingRepository.findBookingsForGuestHostProperty).not.toHaveBeenCalled();
    expect(mockBookingRepository.findBookingsForGuestHost).not.toHaveBeenCalled();
  });

  test("guest can getMessages on own DOMITS pre-booking thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(
      thread({ bookingId: null, propertyId: "property-1", platform: "DOMITS" })
    );
    mockMessageRepository.getMessagesByThreadId.mockResolvedValue([{ id: "message-1" }]);

    const result = await service.getMessages("thread-1", guestAuth);

    expect(result).toEqual({ statusCode: 200, response: [{ id: "message-1" }] });
    expect(mockBookingRepository.findBookingsForGuestHostProperty).not.toHaveBeenCalled();
  });

  test("rejects a non-DOMITS thread with propertyId but no bookingId without a matching reservation", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(
      thread({ bookingId: null, propertyId: "property-1", platform: "WHATSAPP" })
    );
    mockBookingRepository.findBookingsForGuestHostProperty.mockResolvedValue([]);

    await expect(service.getMessages("thread-1", guestAuth)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockBookingRepository.findBookingsForGuestHostProperty).toHaveBeenCalledWith({
      guestId: "guest-1",
      hostId: "host-1",
      propertyId: "property-1",
    });
    expect(mockMessageRepository.getMessagesByThreadId).not.toHaveBeenCalled();
  });

  describe("guest message email", () => {
    const guestMessageNotifier = { notify: jest.fn() };

    beforeEach(() => {
      service = new MessageService({ guestMessageNotifier });
      mockMessageRepository.createMessage.mockResolvedValue({ id: "message-1", createdAt: 2000 });
      mockBookingRepository.getBookingById.mockResolvedValue(booking());
      mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: "booking-1" }));
    });

    test("notifies the host after a guest's message is saved", async () => {
      const result = await service.sendMessage({ threadId: "thread-1", content: "Hello" }, guestAuth);

      expect(result.statusCode).toBe(201);
      expect(guestMessageNotifier.notify).toHaveBeenCalledTimes(1);
      expect(guestMessageNotifier.notify).toHaveBeenCalledWith({
        messageId: "message-1",
        threadId: "thread-1",
        hostId: "host-1",
        propertyId: "property-1",
        createdAt: 2000,
      });
    });

    test("notifies the host when a guest starts a conversation from a booking", async () => {
      mockThreadRepository.findThreadByBookingId.mockResolvedValue(null);
      mockThreadRepository.createThread.mockResolvedValue(thread({ id: "thread-new", bookingId: "booking-1" }));

      await service.sendMessage({ bookingId: "booking-1", content: "Hello" }, guestAuth);

      expect(guestMessageNotifier.notify).toHaveBeenCalledWith(
        expect.objectContaining({ threadId: "thread-new", hostId: "host-1", propertyId: "property-1" })
      );
    });

    test("sends no email for a message from the host", async () => {
      await service.sendMessage({ threadId: "thread-1", content: "Hello" }, hostAuth);

      expect(guestMessageNotifier.notify).not.toHaveBeenCalled();
    });
  });

  describe("inbox channel preferences in /threads", () => {
    const hostThreads = [
      thread({ id: "domits-thread", bookingId: null, propertyId: null }),
      thread({ id: "whatsapp-thread", bookingId: null, propertyId: null, platform: "WHATSAPP" }),
      thread({ id: "channex-thread", bookingId: null, propertyId: null, platform: "CHANNEX" }),
    ];

    beforeEach(() => {
      mockThreadRepository.getThreadsForUser.mockResolvedValue(hostThreads);
    });

    test("leaves out the channels the host switched off", async () => {
      mockInboxChannelPreferences.listForHost.mockResolvedValue([
        { platform: "WHATSAPP", enabled: false },
        { platform: "CHANNEX", enabled: true },
      ]);

      const result = await service.getThreads(hostAuth);

      expect(result.response.map((item) => item.id)).toEqual(["domits-thread", "channex-thread"]);
      expect(mockInboxChannelPreferences.listForHost).toHaveBeenCalledWith("host-1");
      expect(mockMessageRepository.getUnreadCountsForThreads).toHaveBeenCalledWith(
        ["domits-thread", "channex-thread"],
        "host-1"
      );
    });

    test("hides only the booking platform the host switched off", async () => {
      mockThreadRepository.getThreadsForUser.mockResolvedValue([
        channexThreadWithBooking(),
        thread({ id: "airbnb-thread", bookingId: "booking-2", platform: "CHANNEX" }),
        thread({ id: "channex-thread-without-booking", bookingId: null, platform: "CHANNEX" }),
      ]);
      mockBookingRepository.findBookingDetailsForHostBookings.mockResolvedValue({
        "booking-1": { guestName: "Tst Domits", bookingSource: "BookingCom" },
        "booking-2": { guestName: "Ada Guest", bookingSource: "Airbnb" },
      });
      mockInboxChannelPreferences.listForHost.mockResolvedValue([{ platform: "BOOKING_COM", enabled: false }]);

      const result = await service.getThreads(hostAuth);

      expect(result.response.map((item) => item.id)).toEqual(["airbnb-thread", "channex-thread-without-booking"]);
      expect(result.response[0]).toMatchObject({ guestName: "Ada Guest", bookingSource: "Airbnb" });
      expect(mockBookingRepository.findBookingDetailsForHostBookings).toHaveBeenCalledTimes(1);
    });

    test("always shows Domits threads, even with a stored DOMITS row switched off", async () => {
      mockInboxChannelPreferences.listForHost.mockResolvedValue([{ platform: "DOMITS", enabled: false }]);

      const result = await service.getThreads(hostAuth);

      expect(result.response.map((item) => item.id)).toEqual(["domits-thread", "whatsapp-thread", "channex-thread"]);
    });

    test("shows every channel when the preferences cannot be read", async () => {
      const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
      mockInboxChannelPreferences.listForHost.mockRejectedValue(Object.assign(new Error("missing"), { code: "42P01" }));

      const result = await service.getThreads(hostAuth);

      expect(result.response).toHaveLength(3);
      expect(warn).toHaveBeenCalledWith("Inbox channel preferences unavailable, showing every channel", {
        code: "42P01",
      });
      warn.mockRestore();
    });

    test("does not read host preferences for a guest", async () => {
      mockThreadRepository.getThreadsForUser.mockResolvedValue([]);

      await service.getThreads(guestAuth);

      expect(mockInboxChannelPreferences.listForHost).not.toHaveBeenCalled();
    });
  });

  test("keeps host old and external conversations visible in /threads", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      thread({ id: "legacy-thread", bookingId: null, propertyId: null }),
      thread({
        id: "external-thread",
        bookingId: null,
        guestId: "+31612345678",
        propertyId: null,
        platform: "WHATSAPP",
        externalThreadId: "wa-thread-1",
        integrationAccountId: "integration-1",
      }),
    ]);

    const result = await service.getThreads(hostAuth);

    expect(result.response).toEqual([
      expect.objectContaining({ id: "legacy-thread", bookingId: null }),
      expect.objectContaining({
        id: "external-thread",
        platform: "WHATSAPP",
        externalThreadId: "wa-thread-1",
        bookingId: null,
      }),
    ]);
    expect(mockBookingRepository.findBookingsForGuestHost).not.toHaveBeenCalled();
    expect(mockBookingRepository.findBookingsForGuestHostProperty).not.toHaveBeenCalled();
  });

  test("keeps valid guest reservation conversations visible and hides unauthorized ones in /threads", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      thread({ id: "valid-booking-thread", bookingId: "booking-1", propertyId: null }),
      thread({ id: "valid-legacy-thread", bookingId: null, propertyId: null }),
      thread({ id: "unauthorized-thread", bookingId: "booking-unauthorized" }),
    ]);
    mockBookingRepository.getBookingById
      .mockResolvedValueOnce(booking({ id: "booking-1" }))
      .mockResolvedValueOnce(booking({ id: "booking-unauthorized", guestid: "other-guest" }));
    mockBookingRepository.findBookingsForGuestHost.mockResolvedValue([booking({ id: "booking-legacy" })]);

    const result = await service.getThreads(guestAuth);

    expect(result.response.map((item) => item.id)).toEqual(["valid-booking-thread", "valid-legacy-thread"]);
    expect(result.response).toEqual([
      expect.objectContaining({ id: "valid-booking-thread", bookingId: "booking-1" }),
      expect.objectContaining({ id: "valid-legacy-thread", bookingId: null }),
    ]);
  });

  test("preserves host access to legacy threads without booking lookups", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([thread({ bookingId: null, propertyId: null })]);

    const result = await service.getThreads(hostAuth);

    expect(result.response).toEqual([expect.objectContaining({ id: "thread-1", bookingId: null })]);
    expect(mockBookingRepository.getBookingById).not.toHaveBeenCalled();
    expect(mockBookingRepository.findBookingsForGuestHostProperty).not.toHaveBeenCalled();
  });

  test("adds the booking guest name to the host's Channex threads in /threads", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      channexThreadWithBooking(),
      thread({ id: "channex-thread-without-booking", bookingId: null, guestId: "CHANNEX_GUEST_THREAD:t-2", platform: "CHANNEX" }),
      thread({ id: "domits-thread", bookingId: "booking-2", platform: "DOMITS" }),
    ]);
    mockBookingDetailsForBooking1();

    const result = await service.getThreads(hostAuth);

    expect(mockBookingRepository.findBookingDetailsForHostBookings).toHaveBeenCalledWith({
      hostId: "host-1",
      bookingIds: ["booking-1"],
    });
    expectOnlyChannexThreadEnriched(result);
  });

  test("adds guestName only to Channex threads, even when another platform shares the bookingId", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      channexThreadWithBooking(),
      thread({ id: "whatsapp-thread", bookingId: "booking-1", platform: "WHATSAPP" }),
      thread({ id: "domits-thread", bookingId: "booking-1", platform: "DOMITS" }),
    ]);
    mockBookingDetailsForBooking1();

    const result = await service.getThreads(hostAuth);

    expectOnlyChannexThreadEnriched(result);
  });

  test("does not look up booking details when no host Channex thread has a booking", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      thread({ id: "channex-thread-without-booking", bookingId: null, guestId: "CHANNEX_GUEST_THREAD:t-2", platform: "CHANNEX" }),
    ]);

    await service.getThreads(hostAuth);

    expect(mockBookingRepository.findBookingDetailsForHostBookings).not.toHaveBeenCalled();
  });

  test("attaches unreadCount to each visible thread in /threads", async () => {
    mockThreadRepository.getThreadsForUser.mockResolvedValue([
      thread({ id: "thread-unread", bookingId: null, propertyId: null }),
      thread({ id: "thread-read", bookingId: null, propertyId: null }),
    ]);
    mockMessageRepository.getUnreadCountsForThreads.mockResolvedValue({ "thread-unread": 3 });

    const result = await service.getThreads(hostAuth);

    expect(mockMessageRepository.getUnreadCountsForThreads).toHaveBeenCalledWith(
      ["thread-unread", "thread-read"],
      "host-1"
    );
    expect(result.response).toEqual([
      expect.objectContaining({ id: "thread-unread", unreadCount: 3 }),
      expect.objectContaining({ id: "thread-read", unreadCount: 0 }),
    ]);
  });

  test("markThreadRead marks only the authenticated recipient's messages as read", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, propertyId: null }));
    mockMessageRepository.markThreadMessagesRead.mockResolvedValue(2);

    const result = await service.markThreadRead("thread-1", hostAuth);

    expect(result).toEqual({ statusCode: 200, response: { threadId: "thread-1", updated: 2 } });
    expect(mockMessageRepository.markThreadMessagesRead).toHaveBeenCalledWith("thread-1", "host-1");
  });

  test("rejects markThreadRead for a user who is not a participant in the thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(
      thread({ hostId: "host-1", guestId: "guest-1", bookingId: null, propertyId: null })
    );

    await expect(
      service.markThreadRead("thread-1", { userId: "stranger-1", isGuest: true, isHost: false })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mockMessageRepository.markThreadMessagesRead).not.toHaveBeenCalled();
  });

  test("markThreadUnread marks only the latest incoming message as unread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, propertyId: null }));
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue({
      id: "message-9",
      threadId: "thread-1",
      recipientId: "host-1",
    });
    mockMessageRepository.markMessageUnread.mockResolvedValue(1);

    const result = await service.markThreadUnread("thread-1", hostAuth);

    expect(result).toEqual({ statusCode: 200, response: { threadId: "thread-1", updated: 1 } });
    expect(mockMessageRepository.getLatestIncomingMessage).toHaveBeenCalledWith("thread-1", "host-1");
    expect(mockMessageRepository.markMessageUnread).toHaveBeenCalledWith("message-9");
  });

  test("markThreadUnread is a no-op when there is no incoming message for the recipient", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null, propertyId: null }));
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue(null);

    const result = await service.markThreadUnread("thread-1", hostAuth);

    expect(result).toEqual({ statusCode: 200, response: { threadId: "thread-1", updated: 0 } });
    expect(mockMessageRepository.markMessageUnread).not.toHaveBeenCalled();
  });

  test("rejects markThreadUnread for a user who is not a participant in the thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(
      thread({ hostId: "host-1", guestId: "guest-1", bookingId: null, propertyId: null })
    );

    await expect(
      service.markThreadUnread("thread-1", { userId: "stranger-1", isGuest: true, isHost: false })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mockMessageRepository.getLatestIncomingMessage).not.toHaveBeenCalled();
    expect(mockMessageRepository.markMessageUnread).not.toHaveBeenCalled();
  });

  test("closeThread closes the thread when the authenticated user is the host", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ status: "OPEN", bookingId: null, propertyId: null }));

    const result = await service.closeThread("thread-1", hostAuth);

    expect(result).toEqual({ statusCode: 200, response: { threadId: "thread-1", status: "CLOSED" } });
    expect(mockThreadRepository.updateThreadStatus).toHaveBeenCalledWith("thread-1", "CLOSED");
  });

  test("rejects closeThread for the guest participant", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(
      thread({ status: "OPEN", bookingId: null, propertyId: "property-1", platform: "DOMITS" })
    );

    await expect(service.closeThread("thread-1", guestAuth)).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockThreadRepository.updateThreadStatus).not.toHaveBeenCalled();
  });

  test("rejects closeThread for a user who is not a participant in the thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(
      thread({ hostId: "host-1", guestId: "guest-1", bookingId: null, propertyId: null })
    );

    await expect(
      service.closeThread("thread-1", { userId: "stranger-1", isGuest: true, isHost: false })
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mockThreadRepository.updateThreadStatus).not.toHaveBeenCalled();
  });

  test("closing an already-closed thread is idempotent for the host", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ status: "CLOSED", bookingId: null, propertyId: null }));

    const result = await service.closeThread("thread-1", hostAuth);

    expect(result).toEqual({ statusCode: 200, response: { threadId: "thread-1", status: "CLOSED" } });
    expect(mockThreadRepository.updateThreadStatus).not.toHaveBeenCalled();
  });

  test("rejects spoofed sender ids", async () => {
    await expect(
      service.sendMessage({ senderId: "other-user", bookingId: "booking-1", content: "Hello" }, guestAuth)
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockMessageRepository.createMessage).not.toHaveBeenCalled();
  });

  test("rejects mismatched bookingId when sending to an existing thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: "booking-1" }));
    mockBookingRepository.getBookingById.mockResolvedValue(booking());

    await expect(
      service.sendMessage({ threadId: "thread-1", bookingId: "booking-2", content: "Hello" }, guestAuth)
    ).rejects.toMatchObject({
      statusCode: 403,
      code: "FORBIDDEN",
    });
    expect(mockMessageRepository.createMessage).not.toHaveBeenCalled();
  });

  test("takes the host and guest from the thread when an existing-thread send leaves them null", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null }));
    mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "message-1", ...row }));

    const result = await service.sendMessage(
      { threadId: "thread-1", recipientId: "host-1", hostId: null, guestId: null, content: "Hello" },
      guestAuth
    );

    expect(result.statusCode).toBe(201);
    expect(mockMessageRepository.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({ threadId: "thread-1", senderId: "guest-1", recipientId: "host-1" })
    );
  });

  test("rejects a hostId that differs from the thread host when sending to an existing thread", async () => {
    mockThreadRepository.getThreadById.mockResolvedValue(thread({ bookingId: null }));

    await expect(
      service.sendMessage({ threadId: "thread-1", hostId: "guest-1", guestId: "host-1", content: "Hello" }, guestAuth)
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mockMessageRepository.createMessage).not.toHaveBeenCalled();
  });

  test("rejects a guest starting a new conversation without propertyId", async () => {
    await expect(service.sendMessage({ recipientId: "host-1", content: "Hello" }, guestAuth)).rejects.toMatchObject({
      statusCode: 400,
      code: "BAD_REQUEST",
    });
    expect(mockBookingRepository.hostOwnsProperty).not.toHaveBeenCalled();
  });

  test("allows a guest to start a pre-booking conversation when the property belongs to the recipient host", async () => {
    mockBookingRepository.hostOwnsProperty.mockResolvedValue(true);
    mockThreadRepository.findThread.mockResolvedValue(null);
    mockThreadRepository.createThread.mockResolvedValue(thread({ bookingId: null }));
    mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "message-1", ...row }));

    const result = await service.sendMessage(
      { recipientId: "host-1", propertyId: "property-1", content: "Hi, is this available?" },
      guestAuth
    );

    expect(result.statusCode).toBe(201);
    expect(mockBookingRepository.hostOwnsProperty).toHaveBeenCalledWith("host-1", "property-1");
    expect(mockThreadRepository.createThread).toHaveBeenCalledWith(
      expect.objectContaining({
        hostId: "host-1",
        guestId: "guest-1",
        propertyId: "property-1",
        bookingId: null,
      })
    );
  });

  test("rejects a guest pre-booking conversation when the property belongs to a different host", async () => {
    mockBookingRepository.hostOwnsProperty.mockResolvedValue(false);

    await expect(
      service.sendMessage({ recipientId: "host-1", propertyId: "property-1", content: "Hi" }, guestAuth)
    ).rejects.toMatchObject({ statusCode: 400, code: "BAD_REQUEST" });
    expect(mockThreadRepository.createThread).not.toHaveBeenCalled();
  });

  test("rejects a spoofed guestId on a guest pre-booking conversation", async () => {
    mockBookingRepository.hostOwnsProperty.mockResolvedValue(true);

    await expect(
      service.sendMessage(
        { recipientId: "host-1", propertyId: "property-1", guestId: "someone-else", content: "Hi" },
        guestAuth
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mockThreadRepository.createThread).not.toHaveBeenCalled();
  });

  test("rejects a spoofed hostId on a guest pre-booking conversation", async () => {
    mockBookingRepository.hostOwnsProperty.mockResolvedValue(true);

    await expect(
      service.sendMessage(
        { recipientId: "host-1", propertyId: "property-1", hostId: "some-other-host", content: "Hi" },
        guestAuth
      )
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
    expect(mockThreadRepository.createThread).not.toHaveBeenCalled();
  });

  test("allows a host to start a new conversation without a booking", async () => {
    mockThreadRepository.findThread.mockResolvedValue(null);
    mockThreadRepository.createThread.mockResolvedValue(thread({ bookingId: null }));
    mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "message-1", ...row }));

    const result = await service.sendMessage({ recipientId: "guest-1", content: "Welcome!" }, hostAuth);

    expect(result.statusCode).toBe(201);
    expect(mockBookingRepository.hostOwnsProperty).not.toHaveBeenCalled();
    expect(mockThreadRepository.createThread).toHaveBeenCalledWith(
      expect.objectContaining({ hostId: "host-1", guestId: "guest-1", bookingId: null })
    );
  });

  test("refuses a host's new conversation when the recipient is not the guest", async () => {
    await expect(
      service.sendMessage({ recipientId: "guest-1", guestId: "guest-2", content: "Welcome!" }, hostAuth)
    ).rejects.toMatchObject({ statusCode: 403 });

    expect(mockThreadRepository.createThread).not.toHaveBeenCalled();
    expect(mockMessageRepository.createMessage).not.toHaveBeenCalled();
  });

  test("creates guest reservation conversations from booking ownership and stores bookingId", async () => {
    mockBookingRepository.getBookingById.mockResolvedValue(booking());
    mockThreadRepository.findThreadByBookingId.mockResolvedValue(null);
    mockThreadRepository.createThread.mockResolvedValue(thread({ bookingId: "booking-1" }));
    mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "message-1", ...row }));

    const result = await service.sendMessage({ bookingId: "booking-1", content: "Hello host" }, guestAuth);

    expect(result.statusCode).toBe(201);
    expect(mockThreadRepository.findThreadByBookingId).toHaveBeenCalledWith("booking-1");
    expect(mockThreadRepository.createThread).toHaveBeenCalledWith(
      expect.objectContaining({
        hostId: "host-1",
        guestId: "guest-1",
        propertyId: "property-1",
        bookingId: "booking-1",
      })
    );
    expect(mockMessageRepository.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: "thread-1",
        senderId: "guest-1",
        recipientId: "host-1",
        content: "Hello host",
      })
    );
  });

  test("recovers from a concurrent booking-thread insert without duplicating the first message", async () => {
    const duplicateBookingThreadError = Object.assign(new Error("duplicate key"), {
      code: "23505",
      constraint: "idx_unified_thread_domits_booking_unique",
    });

    mockBookingRepository.getBookingById.mockResolvedValue(booking());
    mockThreadRepository.findThreadByBookingId
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(thread({ bookingId: "booking-1" }));
    mockThreadRepository.createThread.mockRejectedValue(duplicateBookingThreadError);
    mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "message-1", ...row }));

    const result = await service.sendMessage({ bookingId: "booking-1", content: "Hello host" }, guestAuth);

    expect(result.statusCode).toBe(201);
    expect(mockThreadRepository.createThread).toHaveBeenCalledTimes(1);
    expect(mockThreadRepository.findThreadByBookingId).toHaveBeenCalledTimes(2);
    expect(mockMessageRepository.createMessage).toHaveBeenCalledTimes(1);
    expect(mockMessageRepository.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: "thread-1",
        senderId: "guest-1",
        recipientId: "host-1",
        content: "Hello host",
      })
    );
  });

  test("does not swallow unrelated booking-thread creation errors", async () => {
    mockBookingRepository.getBookingById.mockResolvedValue(booking());
    mockThreadRepository.findThreadByBookingId.mockResolvedValue(null);
    mockThreadRepository.createThread.mockRejectedValue(new Error("database offline"));

    await expect(service.sendMessage({ bookingId: "booking-1", content: "Hello host" }, guestAuth)).rejects.toThrow(
      "database offline"
    );
    expect(mockMessageRepository.createMessage).not.toHaveBeenCalled();
  });

  describe("owner check: new conversation on an external provider", () => {
    const externalConversationPayload = (platform) => ({
      recipientId: "guest-1",
      platform,
      integrationAccountId: "integration-9",
      externalThreadId: `${platform.toLowerCase()}-thread-9`,
      content: "hi",
    });

    beforeEach(() => {
      mockThreadRepository.upsertExternalThread.mockResolvedValue(
        thread({ id: "external-thread-9", integrationAccountId: "integration-9" })
      );
      mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "message-1", ...row }));
      mockChannexAdapterInstance.sendMessage.mockResolvedValue({ providerMessageId: "msg-1", accepted: true });
      mockWhatsAppAdapterInstance.sendMessage.mockResolvedValue({ providerMessageId: "wamid-1", accepted: true });
    });

    test("rejects a new CHANNEX conversation when the integration belongs to a different host", async () => {
      mockIntegrationAccountRepository.getById.mockResolvedValue({ id: "integration-9", userId: "other-host" });

      await expect(service.sendMessage(externalConversationPayload("CHANNEX"), hostAuth)).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
      expect(mockChannexAdapterInstance.sendMessage).not.toHaveBeenCalled();
    });

    test("rejects a new WHATSAPP conversation when the integration belongs to a different host", async () => {
      mockIntegrationAccountRepository.getById.mockResolvedValue({ id: "integration-9", userId: "other-host" });

      await expect(service.sendMessage(externalConversationPayload("WHATSAPP"), hostAuth)).rejects.toMatchObject({
        statusCode: 403,
        code: "FORBIDDEN",
      });
      expect(mockWhatsAppAdapterInstance.sendMessage).not.toHaveBeenCalled();
    });

    test("allows a new CHANNEX conversation when the integration belongs to the sending host", async () => {
      mockIntegrationAccountRepository.getById.mockResolvedValue({ id: "integration-9", userId: "host-1" });

      const result = await service.sendMessage(externalConversationPayload("CHANNEX"), hostAuth);

      expect(result.statusCode).toBe(201);
      expect(mockChannexAdapterInstance.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ integrationAccountId: "integration-9" })
      );
    });

    test("allows a new WHATSAPP conversation when the integration belongs to the sending host", async () => {
      mockIntegrationAccountRepository.getById.mockResolvedValue({ id: "integration-9", userId: "host-1" });

      const result = await service.sendMessage(externalConversationPayload("WHATSAPP"), hostAuth);

      expect(result.statusCode).toBe(201);
      expect(mockWhatsAppAdapterInstance.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({ integrationAccountId: "integration-9" })
      );
    });
  });
});
