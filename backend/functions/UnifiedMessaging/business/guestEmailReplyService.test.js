import { createReplyAddress } from "../util/emailReplyAddress.js";
import GuestEmailReplyService from "./guestEmailReplyService.js";

const THREAD_ID = "3f2b8c1e-9d47-4a60-8b15-c0de12345678";
const RECEIVED_AT = 1796378400000;
const reply = { secret: "test-secret", domain: "reply.example.com" };
const thread = {
  id: THREAD_ID,
  platform: "DOMITS",
  hostId: "host-1",
  guestId: "guest-1",
  propertyId: "property-1",
  bookingId: "booking-1",
};
const email = {
  id: "ses-1",
  from: "sam@example.com",
  to: ["team@example.com", createReplyAddress(THREAD_ID, reply)],
  text: "We arrive at 16:00.",
  attachmentNames: [],
  isAutomatic: false,
  returnPath: "sam@example.com",
  verdicts: { spam: "PASS", virus: "PASS", dmarc: "PASS", spf: "PASS", dkim: "PASS" },
  receivedAt: RECEIVED_AT,
};

const createService = (overrides = {}) => {
  const deps = {
    isEnabled: () => true,
    replyConfig: () => reply,
    threads: { getThreadById: jest.fn(async () => thread) },
    guestEmails: { getGuestEmail: jest.fn(async () => "Sam@Example.com") },
    ingestion: {
      storeMessages: jest.fn(async () => ({
        storedInboundMessages: [{ messageId: "message-1", createdAt: RECEIVED_AT + 5 }],
      })),
    },
    publish: jest.fn(async () => {}),
    guestMessageNotifier: { notify: jest.fn(async () => {}) },
    ...overrides,
  };
  return { service: new GuestEmailReplyService(deps), ...deps };
};

describe("GuestEmailReplyService", () => {
  let warned;

  beforeEach(() => {
    warned = jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warned.mockRestore();
  });

  test("puts the answer in the booking conversation as a message of the guest", async () => {
    const { service, ingestion, guestEmails } = createService();

    await expect(service.receive(email)).resolves.toEqual({ status: "STORED", threadId: THREAD_ID });

    expect(guestEmails.getGuestEmail).toHaveBeenCalledWith({ guestId: "guest-1", bookingId: "booking-1" });
    expect(ingestion.storeMessages).toHaveBeenCalledWith(thread, [
      {
        platformMessageId: "ses-1",
        senderId: "guest-1",
        recipientId: "host-1",
        content: "We arrive at 16:00.",
        externalCreatedAt: RECEIVED_AT,
        direction: "INBOUND",
        externalSenderType: "GUEST",
        metadata: { channel: "EMAIL" },
      },
    ]);
  });

  test.each([
    ["DKIM", { spf: "GRAY", dkim: "PASS" }],
    ["SPF for the same domain", { spf: "PASS", dkim: "GRAY" }],
  ])("accepts a domain without DMARC when the sender is proven by %s", async (_label, verdicts) => {
    const { service } = createService();

    await expect(
      service.receive({ ...email, verdicts: { ...email.verdicts, dmarc: "GRAY", ...verdicts } })
    ).resolves.toMatchObject({ status: "STORED" });
  });

  test("shows it in the open inbox and emails the host", async () => {
    const { service, publish, guestMessageNotifier } = createService();

    await service.receive(email);

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({ id: "message-1", threadId: THREAD_ID, recipientId: "host-1", platform: "DOMITS" })
    );
    expect(guestMessageNotifier.notify).toHaveBeenCalledWith({
      messageId: "message-1",
      threadId: THREAD_ID,
      hostId: "host-1",
      propertyId: "property-1",
      createdAt: RECEIVED_AT + 5,
    });
  });

  test("still emails the host when the open inbox cannot be updated", async () => {
    const { service, guestMessageNotifier } = createService({
      publish: jest.fn().mockRejectedValue(new Error("down")),
    });

    await expect(service.receive(email)).resolves.toMatchObject({ status: "STORED" });

    expect(guestMessageNotifier.notify).toHaveBeenCalledTimes(1);
  });

  test("names at most 10 attachments", async () => {
    const { service, ingestion } = createService();

    await service.receive({ ...email, text: "", attachmentNames: Array.from({ length: 500 }, (_, i) => `${i}.jpg`) });

    const [{ content }] = ingestion.storeMessages.mock.calls[0][1];
    expect(content).toContain("9.jpg");
    expect(content).not.toContain("10.jpg");
  });

  test("shortens a very long answer", async () => {
    const { service, ingestion } = createService();

    await service.receive({ ...email, text: "a".repeat(20_000) });

    expect(ingestion.storeMessages.mock.calls[0][1][0].content).toBe(`${"a".repeat(10_000)}...`);
  });

  test("names the attachments, because the conversation does not show them yet", async () => {
    const { service, ingestion } = createService();

    await service.receive({ ...email, text: "", attachmentNames: ["passport\n.pdf", "photo.jpg"] });

    expect(ingestion.storeMessages.mock.calls[0][1][0].content).toBe(
      "[Attachments in the email, not shown here: passport .pdf, photo.jpg]"
    );
  });

  test.each([
    ["the switch is off", {}, { isEnabled: () => false }, "SWITCHED_OFF"],
    ["it is an automatic answer", { isAutomatic: true }, {}, "AUTOMATIC"],
    ["it is spam", { verdicts: { ...email.verdicts, spam: "FAIL" } }, {}, "SPAM"],
    ["it has a virus", { verdicts: { ...email.verdicts, virus: "FAIL" } }, {}, "VIRUS"],
    ["the sender is forged", { verdicts: { ...email.verdicts, dmarc: "FAIL" } }, {}, "SENDER_NOT_VERIFIED"],
    ["the sender was not checked", { verdicts: undefined }, {}, "SENDER_NOT_VERIFIED"],
    [
      "the check of the sender did not work",
      { verdicts: { ...email.verdicts, dmarc: "PROCESSING_FAILED" } },
      {},
      "SENDER_NOT_VERIFIED",
    ],
    [
      "the domain has no DMARC and nothing else proves the sender",
      { verdicts: { ...email.verdicts, dmarc: "GRAY", spf: "GRAY", dkim: "GRAY" } },
      {},
      "SENDER_NOT_VERIFIED",
    ],
    [
      "the domain has no DMARC and SPF only proves another domain",
      { returnPath: "sam@attacker.example", verdicts: { ...email.verdicts, dmarc: "GRAY", dkim: "GRAY" } },
      {},
      "SENDER_NOT_VERIFIED",
    ],
    ["no address is a reply address", { to: ["team@example.com"] }, {}, "NO_CONVERSATION"],
    ["the conversation is gone", {}, { threads: { getThreadById: async () => null } }, "NO_CONVERSATION"],
    [
      "the conversation is on a booking platform",
      {},
      { threads: { getThreadById: async () => ({ ...thread, platform: "CHANNEX" }) } },
      "NO_CONVERSATION",
    ],
    ["somebody else answers", { from: "kim@example.com" }, {}, "OTHER_SENDER"],
    ["the guest's email is not known", {}, { guestEmails: { getGuestEmail: async () => null } }, "OTHER_SENDER"],
    ["there is no new text", { text: " " }, {}, "EMPTY"],
  ])("stores nothing when %s, and logs why without personal data", async (_label, patch, overrides, reason) => {
    const { service, ingestion, guestMessageNotifier } = createService(overrides);

    await expect(service.receive({ ...email, ...patch })).resolves.toEqual({ status: "IGNORED", reason });

    expect(ingestion.storeMessages).not.toHaveBeenCalled();
    expect(guestMessageNotifier.notify).not.toHaveBeenCalled();
    expect(JSON.parse(warned.mock.calls[0][0])).toEqual({ event: "GUEST_EMAIL_IGNORED", emailId: "ses-1", reason });
  });

  test("does not tell the host twice when the same email comes in again", async () => {
    const { service, publish, guestMessageNotifier } = createService({
      ingestion: { storeMessages: async () => ({ storedInboundMessages: [] }) },
    });

    await expect(service.receive(email)).resolves.toEqual({ status: "IGNORED", reason: "ALREADY_STORED" });

    expect(publish).not.toHaveBeenCalled();
    expect(guestMessageNotifier.notify).not.toHaveBeenCalled();
  });

  test("throws when the message cannot be stored, so that AWS tries again", async () => {
    const { service } = createService({ ingestion: { storeMessages: jest.fn().mockRejectedValue(new Error("db")) } });

    await expect(service.receive(email)).rejects.toThrow("db");
  });
});
