import { findDomitsOnlyReason, isWhatsAppMessage } from "./messageChannel";

describe("isWhatsAppMessage", () => {
  test.each([
    ["metadata as an object", { channel: "WHATSAPP", whatsappNumber: "31612345678" }],
    ["metadata as a JSON string", JSON.stringify({ channel: "WHATSAPP" })],
  ])("recognises a WhatsApp message from %s", (_label, metadata) => {
    expect(isWhatsAppMessage({ metadata })).toBe(true);
  });

  test.each([
    ["a Domits message", { metadata: { isAutomated: false } }],
    ["another channel", { metadata: { channel: "CHANNEX" } }],
    ["broken metadata", { metadata: "{not json" }],
    ["empty metadata", { metadata: null }],
    ["no message", undefined],
  ])("is false for %s", (_label, message) => {
    expect(isWhatsAppMessage(message)).toBe(false);
  });
});

describe("findDomitsOnlyReason", () => {
  const HOUR = 60 * 60 * 1000;
  const NOW = Date.parse("2026-12-15T12:00:00.000Z");
  const message = (senderId, channel, hoursAgo, extra = {}) => ({
    senderId,
    direction: senderId === "guest-1" && channel ? "INBOUND" : "OUTBOUND",
    externalSenderType: senderId === "guest-1" && channel ? "GUEST" : null,
    createdAt: new Date(NOW - hoursAgo * HOUR).toISOString(),
    metadata: channel ? { channel } : {},
    ...extra,
  });
  const reasonFor = (messages, isWhatsAppConnected = true) =>
    findDomitsOnlyReason({ messages, userId: "host-1", isWhatsAppConnected, now: NOW });

  test("gives no reason when the reply can go on WhatsApp", () => {
    expect(reasonFor([message("guest-1", "WHATSAPP", 1)])).toBeNull();
  });

  test("says that WhatsApp is disconnected", () => {
    expect(reasonFor([message("guest-1", "WHATSAPP", 1)], false)).toBe("DISCONNECTED");
  });

  test("gives no reason when it is not known whether WhatsApp is connected", () => {
    expect(reasonFor([message("guest-1", "WHATSAPP", 1)], null)).toBeNull();
  });

  test("says that the last WhatsApp message is too old, also when the host replied after it", () => {
    expect(reasonFor([message("guest-1", "WHATSAPP", 25), message("host-1", "WHATSAPP", 24)])).toBe("TOO_OLD");
  });

  test("counts from when the guest sent the message, not from when it was stored", () => {
    const storedLate = message("guest-1", "WHATSAPP", 1, { externalCreatedAt: NOW - 25 * HOUR });
    expect(reasonFor([storedLate])).toBe("TOO_OLD");
  });

  test.each([
    ["the guest last wrote on Domits", [message("guest-1", "WHATSAPP", 30), message("guest-1", null, 1)]],
    ["only the host wrote", [message("host-1", "WHATSAPP", 30)]],
    ["the user is the guest and the other host replied on WhatsApp", [message("host-2", "WHATSAPP", 30)]],
    ["there are no messages", []],
  ])("gives no reason when %s", (_label, messages) => {
    expect(reasonFor(messages, false)).toBeNull();
  });
});
