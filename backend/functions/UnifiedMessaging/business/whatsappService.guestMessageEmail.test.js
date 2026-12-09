jest.mock("./publishRealtimeMessage.js", () => ({ __esModule: true, default: jest.fn(async () => {}) }));

const WhatsAppService = require("./whatsappService.js").default;

const threadPayload = {
  integrationAccountId: "integration-1",
  platform: "WHATSAPP",
  externalThreadId: "31600000000",
  hostId: "host-1",
  guestId: "31600000000",
  propertyId: null,
  messages: [{ platformMessageId: "wamid-1", senderId: "31600000000", recipientId: "host-1", direction: "INBOUND" }],
};

const buildService = (ingestResult) => {
  const notify = jest.fn(async () => {});
  const service = new WhatsAppService({ guestMessageNotifier: { notify } });
  service.ingestionService = { ingestExternalThread: jest.fn(async () => ingestResult) };
  return { service, notify };
};

describe("WhatsAppService.processInboundThreads email to the host", () => {
  test("asks for an email for each new guest message", async () => {
    const { service, notify } = buildService({
      statusCode: 200,
      response: { ok: true, threadId: "thread-1", insertedMessages: 1 },
      storedInboundMessages: [{ messageId: "stored-1", createdAt: 5000 }],
    });

    await service.processInboundThreads([threadPayload]);

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({
      messageId: "stored-1",
      threadId: "thread-1",
      hostId: "host-1",
      propertyId: null,
      createdAt: 5000,
    });
  });

  test("asks for no email for a duplicate delivery", async () => {
    const { service, notify } = buildService({
      statusCode: 200,
      response: { ok: true, threadId: "thread-1", insertedMessages: 0 },
      storedInboundMessages: [],
    });

    await service.processInboundThreads([threadPayload]);

    expect(notify).not.toHaveBeenCalled();
  });

  test("asks for no email when the ingest failed", async () => {
    const { service, notify } = buildService({ statusCode: 400, response: { error: "Missing hostId/guestId" } });

    await service.processInboundThreads([threadPayload]);

    expect(notify).not.toHaveBeenCalled();
  });
});
