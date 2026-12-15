jest.mock("./publishRealtimeMessage.js", () => ({ __esModule: true, default: jest.fn(async () => {}) }));

const publishRealtimeMessage = require("./publishRealtimeMessage.js").default;
const WhatsAppService = require("./whatsappService.js").default;
const WhatsAppGuestMatcher = require("./whatsappGuestMatcher.js").default;

const threadPayload = {
  integrationAccountId: "integration-1",
  platform: "WHATSAPP",
  externalThreadId: "31612345678",
  hostId: "host-1",
  guestId: "31612345678",
  propertyId: null,
  status: "OPEN",
  businessNumberMatched: true,
  messages: [
    {
      platformMessageId: "wamid-1",
      senderId: "31612345678",
      recipientId: "host-1",
      content: "What time can I check in?",
      externalCreatedAt: 4000,
      direction: "INBOUND",
      metadata: { channel: "WHATSAPP", guestName: "Sam" },
    },
  ],
};

const stay = { bookingId: "booking-1", guestId: "guest-1", propertyId: "property-1" };
const bookingThread = { id: "booking-thread-1", platform: "DOMITS", bookingId: "booking-1" };
const stored = {
  statusCode: 200,
  response: { ok: true, threadId: "booking-thread-1", insertedMessages: 1 },
  storedInboundMessages: [{ messageId: "stored-1", createdAt: 5000 }],
};

const buildService = ({ findStay = async () => stay, existingThread = bookingThread, storedBefore = null } = {}) => {
  const notify = jest.fn(async () => {});
  const guestMatcher = { findStay: jest.fn(findStay) };
  const threads = {
    findThreadByBookingId: jest.fn(async () => existingThread),
    createThread: jest.fn(async (data) => ({ id: "new-thread-1", ...data })),
  };
  const service = new WhatsAppService({ guestMessageNotifier: { notify }, guestMatcher, threads });
  service.messageRepository = { findByPlatformMessageId: jest.fn(async () => storedBefore) };
  service.ingestionService = {
    ingestExternalThread: jest.fn(async () => ({
      statusCode: 200,
      response: { ok: true, threadId: "whatsapp-thread-1", insertedMessages: 1 },
      storedInboundMessages: [],
    })),
    storeMessages: jest.fn(async () => stored),
  };
  return { service, notify, guestMatcher, threads };
};

describe("WhatsAppService.processInboundThreads into the guest's booking conversation", () => {
  const originalSwitch = process.env.WHATSAPP_GUEST_LINK_ENABLED;

  beforeEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "true";
    publishRealtimeMessage.mockClear();
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = originalSwitch;
    jest.restoreAllMocks();
  });

  test("stores the message in the booking conversation, sent by the guest, with the WhatsApp number to reply to", async () => {
    const { service, guestMatcher } = buildService();

    await service.processInboundThreads([threadPayload]);

    expect(guestMatcher.findStay).toHaveBeenCalledWith({
      hostId: "host-1",
      whatsappNumber: "31612345678",
      sentAt: 4000,
    });
    expect(service.ingestionService.ingestExternalThread).not.toHaveBeenCalled();
    expect(service.ingestionService.storeMessages).toHaveBeenCalledWith(bookingThread, [
      expect.objectContaining({
        platformMessageId: "wamid-1",
        senderId: "guest-1",
        recipientId: "host-1",
        content: "What time can I check in?",
        metadata: {
          channel: "WHATSAPP",
          guestName: "Sam",
          whatsappNumber: "31612345678",
          integrationAccountId: "integration-1",
        },
      }),
    ]);
  });

  test.each([
    ["the match comes out different", async () => null],
    ["the match is the same", async () => stay],
  ])("does not store a message again that WhatsApp sends twice, when %s", async (_label, findStay) => {
    const { service, notify } = buildService({
      findStay,
      storedBefore: { id: "stored-1", threadId: "booking-thread-1" },
    });

    const results = await service.processInboundThreads([threadPayload]);

    expect(service.messageRepository.findByPlatformMessageId).toHaveBeenCalledWith("wamid-1");
    expect(service.ingestionService.ingestExternalThread).not.toHaveBeenCalled();
    expect(service.ingestionService.storeMessages).not.toHaveBeenCalled();
    expect(publishRealtimeMessage).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
    expect(results).toEqual([
      expect.objectContaining({
        statusCode: 200,
        response: expect.objectContaining({ threadId: "booking-thread-1", insertedMessages: 0 }),
      }),
    ]);
  });

  test("starts the booking conversation when there is none yet", async () => {
    const { service, threads } = buildService({ existingThread: null });

    await service.processInboundThreads([threadPayload]);

    expect(threads.createThread).toHaveBeenCalledWith(
      expect.objectContaining({
        hostId: "host-1",
        guestId: "guest-1",
        propertyId: "property-1",
        bookingId: "booking-1",
        platform: "DOMITS",
      })
    );
    expect(service.ingestionService.storeMessages).toHaveBeenCalledWith(
      expect.objectContaining({ id: "new-thread-1" }),
      expect.any(Array)
    );
  });

  test("shows the message live and emails the host for the booking conversation", async () => {
    const { service, notify } = buildService();

    await service.processInboundThreads([threadPayload]);

    expect(publishRealtimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        threadId: "booking-thread-1",
        senderId: "guest-1",
        recipientId: "host-1",
        propertyId: "property-1",
        platform: "DOMITS",
      })
    );
    expect(notify).toHaveBeenCalledWith({
      messageId: "stored-1",
      threadId: "booking-thread-1",
      hostId: "host-1",
      propertyId: "property-1",
      createdAt: 5000,
    });
  });

  test("keeps a separate WhatsApp thread when no guest matches", async () => {
    const { service } = buildService({ findStay: async () => null });

    await service.processInboundThreads([threadPayload]);

    expect(service.ingestionService.ingestExternalThread).toHaveBeenCalledWith(threadPayload);
    expect(service.ingestionService.storeMessages).not.toHaveBeenCalled();
  });

  test("keeps a separate WhatsApp thread when matching fails", async () => {
    const { service } = buildService({
      findStay: async () => {
        throw Object.assign(new Error("database down"), { code: "ECONNRESET" });
      },
    });

    await service.processInboundThreads([threadPayload]);

    expect(service.ingestionService.ingestExternalThread).toHaveBeenCalledWith(threadPayload);
    expect(console.warn).toHaveBeenCalledWith("WHATSAPP_GUEST_MATCH_FAILED", { code: "ECONNRESET" });
  });

  test("keeps a separate WhatsApp thread when a guest profile cannot be read", async () => {
    const realMatcher = new WhatsAppGuestMatcher({
      bookings: {
        findStaysForHost: async () => [
          { id: "booking-1", guestid: "guest-1", property_id: "property-1", arrivaldate: 0, departuredate: 10 ** 13 },
        ],
      },
      guestPhones: {
        getGuestPhone: async () => {
          throw Object.assign(new Error("GetUserInfo down"), { code: "GUEST_PHONE_LOOKUP_FAILED" });
        },
      },
    });
    const { service } = buildService();
    service.guestMatcher = realMatcher;

    await service.processInboundThreads([threadPayload]);

    expect(service.ingestionService.ingestExternalThread).toHaveBeenCalledWith(threadPayload);
    expect(service.ingestionService.storeMessages).not.toHaveBeenCalled();
  });

  test("does not look for the guest when the business number was not recognised", async () => {
    const { service, guestMatcher } = buildService();
    const fallbackPayload = { ...threadPayload, businessNumberMatched: false };

    await service.processInboundThreads([fallbackPayload]);

    expect(guestMatcher.findStay).not.toHaveBeenCalled();
    expect(service.ingestionService.ingestExternalThread).toHaveBeenCalledWith(fallbackPayload);
  });

  test("does not look for the guest while the switch is off", async () => {
    process.env.WHATSAPP_GUEST_LINK_ENABLED = "false";
    const { service, guestMatcher } = buildService();

    await service.processInboundThreads([threadPayload]);

    expect(guestMatcher.findStay).not.toHaveBeenCalled();
    expect(service.ingestionService.ingestExternalThread).toHaveBeenCalledWith(threadPayload);
  });
});

describe("WhatsAppService.normalizeWebhookPayload business number", () => {
  const webhookBody = (phoneNumberId) => ({
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: phoneNumberId },
              contacts: [{ wa_id: "31612345678", profile: { name: "Sam" } }],
              messages: [{ id: "wamid-1", from: "31612345678", timestamp: "1700000000", text: { body: "Hi" } }],
            },
          },
        ],
      },
    ],
  });
  const integration = { id: "integration-1", userId: "host-1", externalAccountId: "phone-number-1" };

  const normalize = async ({ direct, all }, phoneNumberId) => {
    const service = new WhatsAppService({ guestMessageNotifier: { notify: jest.fn() } });
    service.integrationAccounts = {
      findByChannelAndExternalAccountId: jest.fn(async () => direct),
      listByChannel: jest.fn(async () => all),
    };
    jest.spyOn(console, "log").mockImplementation(() => {});
    const { inboundThreads } = await service.normalizeWebhookPayload(webhookBody(phoneNumberId));
    return inboundThreads[0];
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("marks the thread as matched when the business number belongs to the connection", async () => {
    const thread = await normalize({ direct: integration, all: [] }, "phone-number-1");

    expect(thread.businessNumberMatched).toBe(true);
  });

  test("does not mark the thread when the only connection was used as a fallback", async () => {
    const thread = await normalize({ direct: null, all: [integration] }, "phone-number-2");

    expect(thread).toMatchObject({ hostId: "host-1", businessNumberMatched: false });
  });
});
