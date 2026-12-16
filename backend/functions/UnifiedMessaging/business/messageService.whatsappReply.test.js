const {
  createMockMessageRepository,
  createMockThreadRepository,
  createMockBookingRepository,
  hostAuth,
  buildThread,
} = require("./messageServiceTestUtils.js");

const mockMessageRepository = { ...createMockMessageRepository(), getLatestIncomingMessage: jest.fn() };
const mockThreadRepository = createMockThreadRepository();
const mockBookingRepository = createMockBookingRepository();

jest.mock("../data/messageRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockMessageRepository),
}));
jest.mock("../data/threadRepository.js", () => ({
  __esModule: true,
  isDomitsBookingThreadUniqueError: jest.fn(() => false),
  default: jest.fn().mockImplementation(() => mockThreadRepository),
}));
jest.mock("../data/bookingRepository.js", () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => mockBookingRepository),
}));

const MessageService = require("./messageService.js").default;

const NOW = 1_000_000_000_000;
const HOUR = 60 * 60 * 1000;
const bookingThread = buildThread({ id: "thread-1", bookingId: "booking-1", platform: "DOMITS" });

const guestMessage = ({ createdAt = NOW - HOUR, metadata } = {}) => ({
  id: "guest-message-1",
  threadId: "thread-1",
  senderId: "guest-1",
  recipientId: "host-1",
  direction: "INBOUND",
  externalSenderType: "GUEST",
  createdAt,
  metadata: JSON.stringify(
    metadata ?? { channel: "WHATSAPP", whatsappNumber: "31612345678", integrationAccountId: "integration-1" }
  ),
});

const buildService = ({
  integrationOwner = "host-1",
  integrationStatus = "CONNECTED",
  sendMessage = async () => ({ providerMessageId: "wamid-out-1" }),
} = {}) => {
  const whatsapp = { sendMessage: jest.fn(sendMessage), describeFailure: jest.fn(() => ({ channel: "WHATSAPP" })) };
  const integrationAccounts = {
    getById: jest.fn(async () => ({ id: "integration-1", userId: integrationOwner, status: integrationStatus })),
  };
  const service = new MessageService({
    providerAdapters: { WHATSAPP: whatsapp },
    integrationAccounts,
    attachmentSigner: { signMessage: async (message) => message, signMessages: async (messages) => messages },
    guestMessageNotifier: { notify: jest.fn(async () => {}) },
  });
  return { service, whatsapp };
};

const reply = (service, auth = hostAuth) => service.sendMessage({ threadId: "thread-1", content: "From 15:00." }, auth);
const savedRow = () => mockMessageRepository.createMessage.mock.calls[0][0];

describe("MessageService.sendMessage reply to a guest who wrote on WhatsApp", () => {
  const originalSwitch = process.env.WHATSAPP_GUEST_LINK_ENABLED;

  beforeEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "true";
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(NOW);
    mockThreadRepository.getThreadById.mockResolvedValue(bookingThread);
    mockMessageRepository.createMessage.mockImplementation(async (row) => ({ id: "reply-1", createdAt: NOW, ...row }));
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue(guestMessage());
  });

  afterEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = originalSwitch;
    jest.restoreAllMocks();
  });

  test("sends the host's reply to the guest's WhatsApp number and keeps it in the booking conversation", async () => {
    const { service, whatsapp } = buildService();

    const result = await reply(service);

    expect(mockMessageRepository.getLatestIncomingMessage).toHaveBeenCalledWith("thread-1", "host-1");
    expect(whatsapp.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationAccountId: "integration-1",
        recipientId: "31612345678",
        content: "From 15:00.",
      })
    );
    expect(savedRow()).toMatchObject({
      threadId: "thread-1",
      senderId: "host-1",
      recipientId: "guest-1",
      platformMessageId: "wamid-out-1",
      deliveryStatus: "sent",
      direction: "OUTBOUND",
      externalSenderType: "HOST",
    });
    expect(JSON.parse(savedRow().metadata)).toMatchObject({
      channel: "WHATSAPP",
      whatsappNumber: "31612345678",
      integrationAccountId: "integration-1",
    });
    expect(result.statusCode).toBe(201);
  });

  test("sends on WhatsApp when the host replies with only the booking id", async () => {
    mockBookingRepository.getBookingById.mockResolvedValue({
      id: "booking-1",
      guestid: "guest-1",
      hostid: "host-1",
      property_id: "property-1",
    });
    mockThreadRepository.findThreadByBookingId.mockResolvedValue(bookingThread);
    const { service, whatsapp } = buildService();

    await service.sendMessage({ bookingId: "booking-1", content: "From 15:00." }, hostAuth);

    expect(mockMessageRepository.getLatestIncomingMessage).toHaveBeenCalledWith("thread-1", "host-1");
    expect(whatsapp.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ recipientId: "31612345678" }));
    expect(savedRow()).toMatchObject({ threadId: "thread-1", deliveryStatus: "sent" });
  });

  test("sends the text on WhatsApp when the request has text instead of content", async () => {
    const { service, whatsapp } = buildService();

    await service.sendMessage({ threadId: "thread-1", text: "From 15:00." }, hostAuth);

    expect(whatsapp.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ content: "From 15:00." }));
    expect(savedRow()).toMatchObject({ content: "From 15:00.", deliveryStatus: "sent" });
  });

  test("keeps the reply in the booking conversation as failed when WhatsApp refuses it", async () => {
    const { service } = buildService({
      sendMessage: async () => {
        throw Object.assign(new Error("Meta refused"), { code: "WHATSAPP_SEND_FAILED" });
      },
    });

    const result = await reply(service);

    expect(savedRow()).toMatchObject({
      threadId: "thread-1",
      deliveryStatus: "failed",
      errorCode: "WHATSAPP_SEND_FAILED",
    });
    expect(result.statusCode).toBe(502);
  });

  test.each([
    ["the guest last wrote on Domits", guestMessage({ metadata: { isAutomated: false } })],
    ["the guest's WhatsApp message is older than 24 hours", guestMessage({ createdAt: NOW - 25 * HOUR })],
    [
      "the guest sent the WhatsApp message more than 24 hours ago",
      { ...guestMessage({ createdAt: NOW - HOUR }), externalCreatedAt: NOW - 25 * HOUR },
    ],
    ["the guest has not written yet", null],
    [
      "the guest's Domits message carries WhatsApp metadata",
      {
        ...guestMessage({
          metadata: { channel: "WHATSAPP", whatsappNumber: "31699999999", integrationAccountId: "integration-1" },
        }),
        direction: "OUTBOUND",
        externalSenderType: null,
      },
    ],
  ])("sends on Domits when %s", async (_label, latest) => {
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue(latest);
    const { service, whatsapp } = buildService();

    const result = await reply(service);

    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
    expect(savedRow()).toMatchObject({ deliveryStatus: "delivered", externalSenderType: null });
    expect(result.statusCode).toBe(201);
  });

  test("sends on Domits when the host disconnected WhatsApp", async () => {
    const { service, whatsapp } = buildService({ integrationStatus: "DISCONNECTED" });

    const result = await reply(service);

    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
    expect(savedRow()).toMatchObject({ deliveryStatus: "delivered", externalSenderType: null });
    expect(result.statusCode).toBe(201);
  });

  test("sends on Domits without looking for WhatsApp when the switch is off", async () => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "false";
    const { service, whatsapp } = buildService();

    await reply(service);

    expect(mockMessageRepository.getLatestIncomingMessage).not.toHaveBeenCalled();
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
    expect(savedRow()).toMatchObject({ deliveryStatus: "delivered", externalSenderType: null });
  });

  test("does not look for WhatsApp when the guest sends a message", async () => {
    mockBookingRepository.getBookingById.mockResolvedValue({
      id: "booking-1",
      guestid: "guest-1",
      hostid: "host-1",
      property_id: "property-1",
    });
    const { service, whatsapp } = buildService();

    await reply(service, { userId: "guest-1", isGuest: true, isHost: false });

    expect(mockMessageRepository.getLatestIncomingMessage).not.toHaveBeenCalled();
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
  });

  test("refuses to send through a WhatsApp connection of another host", async () => {
    const { service, whatsapp } = buildService({ integrationOwner: "host-2" });

    await expect(reply(service)).rejects.toMatchObject({ statusCode: 403 });
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
    expect(mockMessageRepository.createMessage).not.toHaveBeenCalled();
  });
});

describe("MessageService.retryMessage for a failed WhatsApp reply", () => {
  const originalSwitch = process.env.WHATSAPP_GUEST_LINK_ENABLED;

  const failedReply = () => ({
    id: "reply-1",
    threadId: "thread-1",
    senderId: "host-1",
    recipientId: "guest-1",
    content: "From 15:00.",
    attachments: null,
    deliveryStatus: "failed",
    metadata: JSON.stringify({
      channel: "WHATSAPP",
      whatsappNumber: "31612345678",
      integrationAccountId: "integration-1",
      providerResult: null,
    }),
  });

  beforeEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "true";
    jest.clearAllMocks();
    jest.spyOn(Date, "now").mockReturnValue(NOW);
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue(guestMessage());
    mockThreadRepository.getThreadById.mockResolvedValue(bookingThread);
    mockMessageRepository.getMessageById.mockResolvedValue(failedReply());
    mockMessageRepository.claimFailedMessageForRetry.mockResolvedValue(1);
    mockMessageRepository.updateDeliveryResult.mockImplementation(async (id, patch) => ({
      ...failedReply(),
      id,
      ...patch,
    }));
  });

  afterEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = originalSwitch;
    jest.restoreAllMocks();
  });

  test("resends the reply to the guest's WhatsApp number", async () => {
    const { service, whatsapp } = buildService();

    const result = await service.retryMessage("reply-1", hostAuth);

    expect(whatsapp.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationAccountId: "integration-1",
        recipientId: "31612345678",
        content: "From 15:00.",
      })
    );
    expect(mockMessageRepository.updateDeliveryResult).toHaveBeenCalledWith(
      "reply-1",
      expect.objectContaining({ deliveryStatus: "sent", platformMessageId: "wamid-out-1" })
    );
    expect(result.statusCode).toBe(200);
  });

  test("does not call the guest's older email a WhatsApp message when the host retries", async () => {
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue(
      guestMessage({ createdAt: NOW - 25 * HOUR, metadata: { channel: "EMAIL" } })
    );
    const { service } = buildService();

    await expect(service.retryMessage("reply-1", hostAuth)).resolves.toMatchObject({ statusCode: 200 });
  });

  test("refuses a retry more than 24 hours after the guest's WhatsApp message, with the reason", async () => {
    mockMessageRepository.getLatestIncomingMessage.mockResolvedValue(guestMessage({ createdAt: NOW - 25 * HOUR }));
    const { service, whatsapp } = buildService();

    await expect(service.retryMessage("reply-1", hostAuth)).rejects.toMatchObject({
      statusCode: 409,
      message: "The guest's last WhatsApp message is more than 24 hours old. Send a new message to reply on Domits.",
    });
    expect(mockMessageRepository.claimFailedMessageForRetry).not.toHaveBeenCalled();
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
  });

  test("refuses the retry when the switch is off", async () => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "false";
    const { service, whatsapp } = buildService();

    await expect(service.retryMessage("reply-1", hostAuth)).rejects.toMatchObject({ statusCode: 409 });
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
  });

  test("refuses the retry with a clear message when the host disconnected WhatsApp", async () => {
    const { service, whatsapp } = buildService({ integrationStatus: "DISCONNECTED" });

    await expect(service.retryMessage("reply-1", hostAuth)).rejects.toMatchObject({
      statusCode: 409,
      message: "WhatsApp is not connected. Connect it again to retry this message.",
    });
    expect(mockMessageRepository.claimFailedMessageForRetry).not.toHaveBeenCalled();
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
  });

  test("refuses the retry through a WhatsApp connection of another host", async () => {
    const { service, whatsapp } = buildService({ integrationOwner: "host-2" });

    await expect(service.retryMessage("reply-1", hostAuth)).rejects.toMatchObject({ statusCode: 403 });
    expect(mockMessageRepository.claimFailedMessageForRetry).not.toHaveBeenCalled();
    expect(whatsapp.sendMessage).not.toHaveBeenCalled();
  });
});
