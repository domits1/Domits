const {
  createMockMessageRepository,
  createMockThreadRepository,
  createMockBookingRepository,
  hostAuth,
  buildThread,
} = require("./messageServiceTestUtils.js");

const MessageService = require("./messageService.js").default;

const messageRepository = { ...createMockMessageRepository(), getLatestIncomingMessage: jest.fn() };
const threadRepository = createMockThreadRepository();
const bookingRepository = createMockBookingRepository();

const NOW = 1_000_000_000_000;
const bookingThread = buildThread({
  id: "thread-1",
  bookingId: "booking-1",
  propertyId: "property-1",
  platform: "DOMITS",
});

const buildService = () => {
  const notifyGuest = jest.fn(async () => {});
  const notifyHost = jest.fn(async () => {});
  const adapter = { sendMessage: jest.fn(async () => ({ providerMessageId: "external-1" })) };
  const service = new MessageService({
    providerAdapters: { WHATSAPP: adapter, CHANNEX: adapter },
    integrationAccounts: {
      getById: jest.fn(async () => ({ id: "integration-1", userId: "host-1", status: "CONNECTED" })),
    },
    attachmentSigner: { signMessage: async (message) => message, signMessages: async (messages) => messages },
    guestMessageNotifier: { notify: notifyHost },
    hostMessageNotifier: { notify: notifyGuest },
  });
  Object.assign(service, { messageRepository, threadRepository, bookingRepository });
  return { service, notifyGuest, notifyHost, adapter };
};

const send = (service, auth = hostAuth) => service.sendMessage({ threadId: "thread-1", content: "From 15:00." }, auth);

describe("MessageService.sendMessage email to the guest", () => {
  const originalSwitch = process.env.WHATSAPP_GUEST_LINK_ENABLED;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(NOW);
    threadRepository.getThreadById.mockResolvedValue(bookingThread);
    messageRepository.createMessage.mockImplementation(async (row) => ({
      id: "message-1",
      createdAt: NOW,
      ...row,
    }));
    messageRepository.getLatestIncomingMessage.mockResolvedValue(null);
    bookingRepository.getBookingById.mockResolvedValue({
      id: "booking-1",
      guestid: "guest-1",
      hostid: "host-1",
      property_id: "property-1",
    });
  });

  afterEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = originalSwitch;
    jest.restoreAllMocks();
  });

  test("emails the guest a host message that goes out on Domits", async () => {
    const { service, notifyGuest, notifyHost } = buildService();

    await send(service);

    expect(notifyGuest).toHaveBeenCalledWith({
      messageId: "message-1",
      threadId: "thread-1",
      guestId: "guest-1",
      bookingId: "booking-1",
      propertyId: "property-1",
      content: "From 15:00.",
      attachments: undefined,
      createdAt: NOW,
    });
    expect(notifyHost).not.toHaveBeenCalled();
  });

  test("sends no email when the reply goes out on WhatsApp", async () => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "true";
    messageRepository.getLatestIncomingMessage.mockResolvedValue({
      createdAt: NOW,
      direction: "INBOUND",
      externalSenderType: "GUEST",
      metadata: JSON.stringify({
        channel: "WHATSAPP",
        whatsappNumber: "31612345678",
        integrationAccountId: "integration-1",
      }),
    });
    const { service, notifyGuest, adapter } = buildService();

    await send(service);

    expect(adapter.sendMessage).toHaveBeenCalledTimes(1);
    expect(notifyGuest).not.toHaveBeenCalled();
  });

  test("sends no email for a conversation of a booking platform", async () => {
    threadRepository.getThreadById.mockResolvedValue({
      ...bookingThread,
      platform: "CHANNEX",
      integrationAccountId: "integration-1",
      externalThreadId: "external-thread-1",
    });
    const { service, notifyGuest, adapter } = buildService();

    await send(service);

    expect(adapter.sendMessage).toHaveBeenCalledTimes(1);
    expect(notifyGuest).not.toHaveBeenCalled();
  });

  test("emails the host and not the guest when the guest writes", async () => {
    const { service, notifyGuest, notifyHost } = buildService();

    await send(service, { userId: "guest-1", isGuest: true, isHost: false });

    expect(notifyHost).toHaveBeenCalledTimes(1);
    expect(notifyGuest).not.toHaveBeenCalled();
  });
});
