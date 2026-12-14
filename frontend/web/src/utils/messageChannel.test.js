import { isWhatsAppMessage } from "./messageChannel";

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
