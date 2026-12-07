const { badRequest } = require("../util/httpErrors.js");

const ChannexWebhookService = require("./channexWebhookService.js").default;
const { baseWebhookEvent: baseChannexWebhookEvent } = require("./channexWebhookFixtures.js");
const {
  buildDeterministicChannexBookingId,
} = require("../.shared/channelManagement/repositories/channexExternalBookingImportRepository.js");

const SECRET_HEADER = "X-Channex-Webhook-Secret";
const VALID_SECRET = "test-channex-webhook-secret";

const buildLambdaEvent = ({ secret = VALID_SECRET, body, rawBody, headers = {} } = {}) => ({
  httpMethod: "POST",
  path: "/default/webhooks/channex",
  headers: {
    ...(secret !== null ? { [SECRET_HEADER]: secret } : {}),
    ...headers,
  },
  body: rawBody !== undefined ? rawBody : JSON.stringify(body ?? baseChannexWebhookEvent()),
});

const propertyMapping = {
  integrationAccountId: "integration-1",
  domitsPropertyId: "domits-property-1",
  externalPropertyId: "channex-property-1",
  status: "ACTIVE",
  updatedAt: 1000,
};

const integrationAccount = {
  id: "integration-1",
  userId: "host-1",
  channel: "CHANNEX",
  status: "CONNECTED",
};

const normalizedPayload = {
  integrationAccountId: "integration-1",
  platform: "CHANNEX",
  externalThreadId: "channex-thread-1",
  hostId: "host-1",
  guestId: "CHANNEX_GUEST:channex-booking-1",
  propertyId: "domits-property-1",
  status: "OPEN",
  messages: [
    {
      platformMessageId: "channex-msg-1",
      senderId: "CHANNEX_GUEST:channex-booking-1",
      recipientId: "host-1",
      content: "Thanks a lot.",
      externalCreatedAt: 1640304000000,
      direction: "INBOUND",
      metadata: { channexAttachments: [], channexHaveAttachment: false },
    },
  ],
};

const existingThread = {
  id: "thread-1",
  integrationAccountId: "integration-1",
  platform: "CHANNEX",
  externalThreadId: "channex-thread-1",
  hostId: "host-1",
  guestId: "CHANNEX_GUEST_THREAD:channex-thread-1",
  bookingId: null,
};

const assertNoSideEffects = (deps, { properties = true, accounts = true, normalize = true, ingest = true } = {}) => {
  if (properties) expect(deps.properties.findByExternalPropertyId).not.toHaveBeenCalled();
  if (accounts) expect(deps.accounts.getById).not.toHaveBeenCalled();
  if (normalize) expect(deps.normalizeInboundMessage).not.toHaveBeenCalled();
  if (ingest) expect(deps.ingestionService.ingestExternalThread).not.toHaveBeenCalled();
};

const buildService = ({
  findByExternalPropertyId = jest.fn().mockResolvedValue([propertyMapping]),
  getById = jest.fn().mockResolvedValue(integrationAccount),
  ingestExternalThread = jest.fn().mockResolvedValue({
    statusCode: 200,
    response: {
      ok: true,
      threadId: "thread-xyz",
      insertedMessages: 1,
      insertedMessageIds: { "channex-msg-1": "stored-1" },
    },
  }),
  normalizeInboundMessage = jest.fn().mockReturnValue(normalizedPayload),
  findExternalThread = jest.fn().mockResolvedValue(existingThread),
  updateThreadGuestId = jest.fn().mockResolvedValue({ ...existingThread, guestId: "CHANNEX_GUEST:channex-booking-1" }),
  updateThreadBookingId = jest.fn().mockResolvedValue({}),
  realtimePublisher = jest.fn().mockResolvedValue(undefined),
  notify = jest.fn().mockResolvedValue(undefined),
} = {}) => {
  const deps = {
    properties: { findByExternalPropertyId },
    accounts: { getById },
    ingestionService: { ingestExternalThread },
    normalizeInboundMessage,
    threads: { findExternalThread, updateThreadGuestId, updateThreadBookingId },
    realtimePublisher,
    guestMessageNotifier: { notify },
  };
  return { service: new ChannexWebhookService(deps), deps };
};

const runUnmappedScenario = async (depsOverrides, noSideEffectOptions) => {
  const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  const { service, deps } = buildService(depsOverrides);

  const result = await service.handleWebhookEvent(buildLambdaEvent());

  expect(result).toEqual({
    statusCode: 200,
    response: { ok: true, ingested: false, reason: "PROPERTY_NOT_MAPPED" },
  });
  assertNoSideEffects(deps, noSideEffectOptions);
  expect(warnSpy).toHaveBeenCalled();
  expect(warnSpy.mock.calls[0].join(" ")).toContain("channex-property-1");

  warnSpy.mockRestore();
};

const runMappingsScenario = async (mappings) => {
  const findByExternalPropertyId = jest.fn().mockResolvedValue(mappings);
  const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});
  const { service, deps } = buildService({ findByExternalPropertyId });

  await service.handleWebhookEvent(buildLambdaEvent());

  return { deps, warnSpy };
};

const baseBookingAssignedWebhookEvent = (overrides = {}) => {
  const { payload: payloadOverrides = {}, ...topLevelOverrides } = overrides;

  return {
    event: "message_thread_booking_assigned",
    property_id: "channex-property-1",
    payload: {
      booking_id: "channex-booking-1",
      message_thread_id: "channex-thread-1",
      ...payloadOverrides,
    },
    ...topLevelOverrides,
  };
};

describe("ChannexWebhookService.handleWebhookEvent", () => {
  const originalSecret = process.env.CHANNEX_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.CHANNEX_WEBHOOK_SECRET = VALID_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.CHANNEX_WEBHOOK_SECRET;
    } else {
      process.env.CHANNEX_WEBHOOK_SECRET = originalSecret;
    }
  });

  test("valid guest webhook with a valid secret resolves context, normalizes, and ingests exactly once", async () => {
    const { service, deps } = buildService();
    const webhookEvent = baseChannexWebhookEvent();

    const result = await service.handleWebhookEvent(buildLambdaEvent({ body: webhookEvent }));

    expect(deps.properties.findByExternalPropertyId).toHaveBeenCalledWith("channex-property-1");
    expect(deps.accounts.getById).toHaveBeenCalledWith("integration-1");
    expect(deps.normalizeInboundMessage).toHaveBeenCalledWith(webhookEvent, {
      integrationAccountId: "integration-1",
      hostId: "host-1",
      propertyId: "domits-property-1",
      guestId: "CHANNEX_GUEST:channex-booking-1",
    });
    expect(deps.ingestionService.ingestExternalThread).toHaveBeenCalledTimes(1);
    expect(deps.ingestionService.ingestExternalThread).toHaveBeenCalledWith(normalizedPayload);
    expect(result).toEqual({
      statusCode: 200,
      response: {
        ok: true,
        threadId: "thread-xyz",
        insertedMessages: 1,
        insertedMessageIds: { "channex-msg-1": "stored-1" },
      },
    });
  });

  test.each([
    [
      "missing shared secret returns 403 without touching repositories, normalizer, or ingestion",
      { secret: null },
      { statusCode: 403, response: { error: "FORBIDDEN" } },
      false,
    ],
    [
      "wrong shared secret returns 403 without touching repositories, normalizer, or ingestion",
      { secret: "not-the-right-secret" },
      { statusCode: 403, response: { error: "FORBIDDEN" } },
      false,
    ],
    [
      "wrong secret with the same length as the valid secret still returns 403 (exercises timingSafeEqual itself, not just the length guard)",
      { secret: "x".repeat(VALID_SECRET.length) },
      { statusCode: 403, response: { error: "FORBIDDEN" } },
      false,
    ],
    [
      "a body that is not valid JSON returns 400, matching the WhatsApp webhook's invalid-JSON handling",
      { rawBody: "{not valid json" },
      { statusCode: 400, response: { error: "Invalid JSON body" } },
      true,
    ],
    [
      'a webhook event type other than "message" is ignored early, with no property/account lookup or ingestion',
      { body: baseChannexWebhookEvent({ event: "ota_ping" }) },
      { statusCode: 200, response: { ok: true, ingested: false, reason: "EVENT_IGNORED" } },
      true,
    ],
  ])("%s", async (_name, eventOverrides, expected, exact) => {
    const { service, deps } = buildService();

    const result = await service.handleWebhookEvent(buildLambdaEvent(eventOverrides));

    if (exact) {
      expect(result).toEqual(expected);
    } else {
      expect(result).toMatchObject(expected);
    }
    assertNoSideEffects(deps);
  });

  test("sender property echo (normalizer returns null) returns 200 and does not ingest", async () => {
    const normalizeInboundMessage = jest.fn().mockReturnValue(null);
    const { service, deps } = buildService({ normalizeInboundMessage });

    const result = await service.handleWebhookEvent(
      buildLambdaEvent({ body: baseChannexWebhookEvent({ payload: { sender: "property" } }) })
    );

    expect(result).toEqual({
      statusCode: 200,
      response: { ok: true, ingested: false, reason: "SKIPPED_NON_GUEST_SENDER" },
    });
    expect(deps.ingestionService.ingestExternalThread).not.toHaveBeenCalled();
  });

  test("no ACTIVE mapping (findByExternalPropertyId returns an empty list) returns 200, logs a warning with the property id, and does not resolve the account or ingest", async () => {
    const findByExternalPropertyId = jest.fn().mockResolvedValue([]);
    await runUnmappedScenario({ findByExternalPropertyId }, { properties: false });
  });

  test("several ACTIVE mappings: the newest (first in the ordered list) is used, and a warning is logged with the property id and count", async () => {
    const newerMapping = { ...propertyMapping, integrationAccountId: "integration-1", updatedAt: 2000 };
    const olderMapping = { ...propertyMapping, integrationAccountId: "integration-2", updatedAt: 1000 };
    const { deps, warnSpy } = await runMappingsScenario([newerMapping, olderMapping]);

    expect(deps.accounts.getById).toHaveBeenCalledWith("integration-1");
    expect(warnSpy).toHaveBeenCalled();
    const loggedText = warnSpy.mock.calls[0].join(" ");
    expect(loggedText).toContain("channex-property-1");
    expect(loggedText).toContain("2");

    warnSpy.mockRestore();
  });

  test("a single ACTIVE mapping does not log a warning", async () => {
    const { warnSpy } = await runMappingsScenario([propertyMapping]);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  test("newest mapping's account has the wrong channel: PROPERTY_NOT_MAPPED, no ingestion", async () => {
    const getById = jest.fn().mockResolvedValue({
      id: "integration-1",
      userId: "host-1",
      channel: "WHATSAPP",
      status: "CONNECTED",
    });
    await runUnmappedScenario({ getById }, { properties: false, accounts: false });
  });

  test("newest mapping's account is DISCONNECTED: PROPERTY_NOT_MAPPED, no ingestion", async () => {
    const getById = jest.fn().mockResolvedValue({
      id: "integration-1",
      userId: "host-1",
      channel: "CHANNEX",
      status: "DISCONNECTED",
    });
    await runUnmappedScenario({ getById }, { properties: false, accounts: false });
  });

  test("malformed message payload propagates the normalizer's badRequest as a 400", async () => {
    const normalizeInboundMessage = jest.fn(() => {
      throw badRequest("Channex message payload.id is required.");
    });
    const { service, deps } = buildService({ normalizeInboundMessage });

    await expect(
      service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent({ payload: { id: null } }) }))
    ).rejects.toMatchObject({ statusCode: 400, code: "BAD_REQUEST" });

    expect(deps.ingestionService.ingestExternalThread).not.toHaveBeenCalled();
  });

  test("no booking_id passes a null guestId to the normalizer, allowing its thread fallback", async () => {
    const normalizeInboundMessage = jest.fn().mockReturnValue(normalizedPayload);
    const { service, deps } = buildService({ normalizeInboundMessage });

    await service.handleWebhookEvent(
      buildLambdaEvent({ body: baseChannexWebhookEvent({ payload: { booking_id: null } }) })
    );

    expect(deps.normalizeInboundMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ guestId: null })
    );
  });

  test("ingestion error/non-2xx result is returned unchanged, not swallowed or converted", async () => {
    const ingestExternalThread = jest.fn().mockResolvedValue({
      statusCode: 500,
      response: { error: "DB_WRITE_FAILED" },
    });
    const { service } = buildService({ ingestExternalThread });

    const result = await service.handleWebhookEvent(buildLambdaEvent());

    expect(result).toEqual({
      statusCode: 500,
      response: { error: "DB_WRITE_FAILED" },
    });
  });

  describe("message_thread_booking_assigned", () => {
    test("valid event finds the thread, updates guestId, and returns 200 without touching messages", async () => {
      const { service, deps } = buildService();

      const result = await service.handleWebhookEvent(
        buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() })
      );

      expect(deps.properties.findByExternalPropertyId).toHaveBeenCalledWith("channex-property-1");
      expect(deps.accounts.getById).toHaveBeenCalledWith("integration-1");
      expect(deps.threads.findExternalThread).toHaveBeenCalledWith({
        integrationAccountId: "integration-1",
        platform: "CHANNEX",
        externalThreadId: "channex-thread-1",
      });
      expect(deps.threads.updateThreadGuestId).toHaveBeenCalledWith("thread-1", "CHANNEX_GUEST:channex-booking-1");
      expect(result).toEqual({ statusCode: 200, response: { ok: true } });
      expect(deps.normalizeInboundMessage).not.toHaveBeenCalled();
      expect(deps.ingestionService.ingestExternalThread).not.toHaveBeenCalled();
    });

    test("thread not found returns 200 THREAD_NOT_FOUND and does not update", async () => {
      const findExternalThread = jest.fn().mockResolvedValue(null);
      const { service, deps } = buildService({ findExternalThread });

      const result = await service.handleWebhookEvent(
        buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() })
      );

      expect(result).toEqual({
        statusCode: 200,
        response: { ok: true, ingested: false, reason: "THREAD_NOT_FOUND" },
      });
      expect(deps.threads.updateThreadGuestId).not.toHaveBeenCalled();
    });

    test("unmapped property returns 200 PROPERTY_NOT_MAPPED without looking up the thread", async () => {
      const findByExternalPropertyId = jest.fn().mockResolvedValue([]);
      const { service, deps } = buildService({ findByExternalPropertyId });

      const result = await service.handleWebhookEvent(
        buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() })
      );

      expect(result).toEqual({
        statusCode: 200,
        response: { ok: true, ingested: false, reason: "PROPERTY_NOT_MAPPED" },
      });
      expect(deps.threads.findExternalThread).not.toHaveBeenCalled();
      expect(deps.threads.updateThreadGuestId).not.toHaveBeenCalled();
    });

    test("missing booking_id rejects with a 400 badRequest", async () => {
      const { service, deps } = buildService();

      await expect(
        service.handleWebhookEvent(
          buildLambdaEvent({ body: baseBookingAssignedWebhookEvent({ payload: { booking_id: null } }) })
        )
      ).rejects.toMatchObject({ statusCode: 400, code: "BAD_REQUEST" });

      expect(deps.threads.findExternalThread).not.toHaveBeenCalled();
      expect(deps.threads.updateThreadGuestId).not.toHaveBeenCalled();
    });

    test("missing message_thread_id rejects with a 400 badRequest", async () => {
      const { service, deps } = buildService();

      await expect(
        service.handleWebhookEvent(
          buildLambdaEvent({ body: baseBookingAssignedWebhookEvent({ payload: { message_thread_id: null } }) })
        )
      ).rejects.toMatchObject({ statusCode: 400, code: "BAD_REQUEST" });

      expect(deps.threads.findExternalThread).not.toHaveBeenCalled();
      expect(deps.threads.updateThreadGuestId).not.toHaveBeenCalled();
    });

    test("duplicate delivery (thread already has the target guestId) returns 200 and does not update again", async () => {
      const alreadyAssignedThread = { ...existingThread, guestId: "CHANNEX_GUEST:channex-booking-1" };
      const findExternalThread = jest.fn().mockResolvedValue(alreadyAssignedThread);
      const { service, deps } = buildService({ findExternalThread });

      const result = await service.handleWebhookEvent(
        buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() })
      );

      expect(result).toEqual({ statusCode: 200, response: { ok: true } });
      expect(deps.threads.updateThreadGuestId).not.toHaveBeenCalled();
    });

    test("wrong or missing secret still returns 403 for this event type", async () => {
      const { service, deps } = buildService();

      const missing = await service.handleWebhookEvent(
        buildLambdaEvent({ secret: null, body: baseBookingAssignedWebhookEvent() })
      );
      const wrong = await service.handleWebhookEvent(
        buildLambdaEvent({ secret: "not-the-right-secret", body: baseBookingAssignedWebhookEvent() })
      );

      expect(missing).toMatchObject({ statusCode: 403, response: { error: "FORBIDDEN" } });
      expect(wrong).toMatchObject({ statusCode: 403, response: { error: "FORBIDDEN" } });
      expect(deps.properties.findByExternalPropertyId).not.toHaveBeenCalled();
      expect(deps.threads.findExternalThread).not.toHaveBeenCalled();
      expect(deps.threads.updateThreadGuestId).not.toHaveBeenCalled();
    });
  });

  describe("message_thread_booking_assigned", () => {
    test("thread with bookingId null: updateThreadBookingId is called with the deterministic id", async () => {
      const { service, deps } = buildService();

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() }));

      const expectedBookingId = buildDeterministicChannexBookingId("integration-1", "channex-booking-1");
      expect(deps.threads.updateThreadBookingId).toHaveBeenCalledWith("thread-1", expectedBookingId);
    });

    test("thread already has the deterministic bookingId: updateThreadBookingId is not called again", async () => {
      const expectedBookingId = buildDeterministicChannexBookingId("integration-1", "channex-booking-1");
      const findExternalThread = jest.fn().mockResolvedValue({ ...existingThread, bookingId: expectedBookingId });
      const { service, deps } = buildService({ findExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() }));

      expect(deps.threads.updateThreadBookingId).not.toHaveBeenCalled();
    });
  });

  describe("message event", () => {
    test("booking_id present and ingest succeeds: updateThreadBookingId is called with the ingested threadId and the deterministic id", async () => {
      const { service, deps } = buildService();

      const result = await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      const expectedBookingId = buildDeterministicChannexBookingId("integration-1", "channex-booking-1");
      expect(deps.threads.updateThreadBookingId).toHaveBeenCalledWith(result.response.threadId, expectedBookingId);
    });

    test("no booking_id in the payload: updateThreadBookingId is not called", async () => {
      const { service, deps } = buildService();

      await service.handleWebhookEvent(
        buildLambdaEvent({ body: baseChannexWebhookEvent({ payload: { booking_id: null } }) })
      );

      expect(deps.threads.updateThreadBookingId).not.toHaveBeenCalled();
    });

    test("failed ingest (non-2xx result): updateThreadBookingId is not called", async () => {
      const ingestExternalThread = jest.fn().mockResolvedValue({
        statusCode: 400,
        response: { error: "Channex message payload.id is required." },
      });
      const { service, deps } = buildService({ ingestExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.threads.updateThreadBookingId).not.toHaveBeenCalled();
    });
  });

  describe("live delivery to the host's open inbox", () => {
    const publishedMessage = {
      id: "stored-1",
      senderId: "CHANNEX_GUEST:channex-booking-1",
      userId: "CHANNEX_GUEST:channex-booking-1",
      recipientId: "host-1",
      text: "Thanks a lot.",
      content: "Thanks a lot.",
      threadId: "thread-xyz",
      propertyId: "domits-property-1",
      metadata: { channexAttachments: [], channexHaveAttachment: false },
      createdAt: 1640304000000,
      platform: "CHANNEX",
      integrationAccountId: "integration-1",
      externalThreadId: "channex-thread-1",
      type: "message",
    };

    test("a new guest message is published once to the host, with the thread it was stored in", async () => {
      const { service, deps } = buildService();

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.realtimePublisher).toHaveBeenCalledTimes(1);
      expect(deps.realtimePublisher).toHaveBeenCalledWith(publishedMessage);
    });

    test("only the messages that were inserted are published, each with its stored id", async () => {
      const normalizeInboundMessage = jest.fn().mockReturnValue({
        ...normalizedPayload,
        messages: [
          { ...normalizedPayload.messages[0], platformMessageId: "pm-1", content: "already stored" },
          { ...normalizedPayload.messages[0], platformMessageId: "pm-2", content: "new one" },
        ],
      });
      const ingestExternalThread = jest.fn().mockResolvedValue({
        statusCode: 200,
        response: { ok: true, threadId: "thread-xyz", insertedMessages: 1, insertedMessageIds: { "pm-2": "stored-2" } },
      });
      const { service, deps } = buildService({ normalizeInboundMessage, ingestExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.realtimePublisher).toHaveBeenCalledTimes(1);
      expect(deps.realtimePublisher).toHaveBeenCalledWith(
        expect.objectContaining({ id: "stored-2", content: "new one", threadId: "thread-xyz" })
      );
    });

    test("a duplicate delivery (nothing inserted) is not published again", async () => {
      const ingestExternalThread = jest.fn().mockResolvedValue({
        statusCode: 200,
        response: { ok: true, threadId: "thread-xyz", insertedMessages: 0, insertedMessageIds: {} },
      });
      const { service, deps } = buildService({ ingestExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.realtimePublisher).not.toHaveBeenCalled();
    });

    test("a message the host sent (normalizer returns null) is not published", async () => {
      const { service, deps } = buildService({ normalizeInboundMessage: jest.fn().mockReturnValue(null) });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.realtimePublisher).not.toHaveBeenCalled();
    });

    test("an unmapped property is not published", async () => {
      jest.spyOn(console, "warn").mockImplementation(() => {});
      const { service, deps } = buildService({ findByExternalPropertyId: jest.fn().mockResolvedValue([]) });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.realtimePublisher).not.toHaveBeenCalled();
      console.warn.mockRestore();
    });

    test("a failed ingest is not published", async () => {
      const ingestExternalThread = jest.fn().mockResolvedValue({
        statusCode: 400,
        response: { error: "Channex message payload.id is required." },
      });
      const { service, deps } = buildService({ ingestExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.realtimePublisher).not.toHaveBeenCalled();
    });

    test("an ignored event type is not published", async () => {
      const { service, deps } = buildService();

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent({ event: "ota_ping" }) }));

      expect(deps.realtimePublisher).not.toHaveBeenCalled();
    });

    test("message_thread_booking_assigned is not published", async () => {
      const { service, deps } = buildService();

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() }));

      expect(deps.realtimePublisher).not.toHaveBeenCalled();
    });

    test("a failing booking update still leaves the message published", async () => {
      const updateThreadBookingId = jest.fn().mockRejectedValue(new Error("booking update failed"));
      const { service, deps } = buildService({ updateThreadBookingId });

      await expect(
        service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }))
      ).rejects.toThrow("booking update failed");

      expect(deps.realtimePublisher).toHaveBeenCalledTimes(1);
    });

    test("a publisher that throws is logged and the webhook still returns the ingest result", async () => {
      const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const realtimePublisher = jest.fn().mockRejectedValue(new Error("websocket lambda unavailable"));
      const { service } = buildService({ realtimePublisher });

      const result = await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(result).toEqual({
        statusCode: 200,
        response: {
          ok: true,
          threadId: "thread-xyz",
          insertedMessages: 1,
          insertedMessageIds: { "channex-msg-1": "stored-1" },
        },
      });
      expect(errorSpy).toHaveBeenCalled();
      errorSpy.mockRestore();
    });
  });

  describe("email to the host", () => {
    const storedResult = (storedInboundMessages) =>
      jest.fn().mockResolvedValue({
        statusCode: 200,
        response: { ok: true, threadId: "thread-xyz", insertedMessages: storedInboundMessages.length },
        storedInboundMessages,
      });

    test("asks for an email for each new guest message, after the booking is linked", async () => {
      const ingestExternalThread = storedResult([{ messageId: "stored-1", createdAt: 5000 }]);
      const { service, deps } = buildService({ ingestExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.guestMessageNotifier.notify).toHaveBeenCalledTimes(1);
      expect(deps.guestMessageNotifier.notify).toHaveBeenCalledWith({
        messageId: "stored-1",
        threadId: "thread-xyz",
        hostId: "host-1",
        propertyId: "domits-property-1",
        createdAt: 5000,
      });
      expect(deps.threads.updateThreadBookingId.mock.invocationCallOrder[0]).toBeLessThan(
        deps.guestMessageNotifier.notify.mock.invocationCallOrder[0]
      );
    });

    test("asks for no email for a duplicate delivery", async () => {
      const { service, deps } = buildService({ ingestExternalThread: storedResult([]) });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.guestMessageNotifier.notify).not.toHaveBeenCalled();
    });

    test("asks for no email when the ingest failed", async () => {
      const ingestExternalThread = jest.fn().mockResolvedValue({ statusCode: 400, response: { error: "bad" } });
      const { service, deps } = buildService({ ingestExternalThread });

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseChannexWebhookEvent() }));

      expect(deps.guestMessageNotifier.notify).not.toHaveBeenCalled();
    });

    test("asks for no email for a booking link event", async () => {
      const { service, deps } = buildService();

      await service.handleWebhookEvent(buildLambdaEvent({ body: baseBookingAssignedWebhookEvent() }));

      expect(deps.guestMessageNotifier.notify).not.toHaveBeenCalled();
    });
  });
});
