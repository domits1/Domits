jest.mock("@aws-sdk/client-ses", () => ({
  SESClient: jest.fn(() => ({ send: jest.fn() })),
  SendEmailCommand: jest.fn(input => ({ input })),
}), { virtual: true });

import { SESClient } from "@aws-sdk/client-ses";
import { handler } from "../../../EmailNotificationService-source/index.mjs";

const body = { toEmail: "guest@example.com", subject: "Review your stay", body: "Plain text invitation" };
const client = () => SESClient.mock.results[0].value;
afterEach(() => { client().send.mockReset(); jest.restoreAllMocks(); });

test("logs a dependency failure but returns only a generic message", async () => {
  const error = new Error("Sensitive provider details for guest@example.com");
  client().send.mockRejectedValue(error);
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  const response = await handler({ body });
  expect(response.statusCode).toBe(500);
  expect(JSON.parse(response.body)).toEqual({ message: "Failed to send email." });
  expect(response.body).not.toContain(error.message);
  expect(log).toHaveBeenCalledWith("Error sending email:", error);
});

test.each([undefined, "<p>HTML invitation</p>"])("preserves successful delivery payload with optional HTML %s", async htmlBody => {
  client().send.mockResolvedValue({});
  expect((await handler({ body: JSON.stringify({ ...body, htmlBody }) })).statusCode).toBe(200);
  const { input } = client().send.mock.calls[0][0];
  expect(input.Message.Body.Text.Data).toBe(body.body);
  expect(input.Message.Body.Html?.Data).toBe(htmlBody);
});

const sentInput = async (extra) => {
  client().send.mockResolvedValue({});
  expect((await handler({ body: { ...body, ...extra } })).statusCode).toBe(200);
  return client().send.mock.calls[0][0].input;
};
const PLAIN_ADDRESS = /^[^\s<>"]+@[^\s<>"]+$/;
const addressOf = (source) => source.match(/<([^<>]+)>$/)?.[1];

test("sends under the site name and lets the guest reply to the host", async () => {
  const input = await sentInput({ senderName: "Kahani Paradise", replyTo: "host@example.com" });
  expect(input.Source).toMatch(/^"Kahani Paradise" <[^<>]+>$/);
  expect(addressOf(input.Source)).toMatch(PLAIN_ADDRESS);
  expect(input.ReplyToAddresses).toEqual(["host@example.com"]);
});

test("keeps the plain sender and no reply-to when the caller gives none", async () => {
  const input = await sentInput({});
  expect(input.Source).toMatch(PLAIN_ADDRESS);
  expect(input).not.toHaveProperty("ReplyToAddresses");
});

test.each([
  ["a line break", "Villa\r\nBcc: someone@example.com", '"Villa Bcc: someone@example.com"'],
  ["quotes and a backslash", 'The "Best" \\ Stay', '"The \\"Best\\" \\\\ Stay"'],
  ["only spaces", "   ", null],
  ["a number", 42, null],
])("makes a safe sender name from %s", async (_, senderName, expected) => {
  const input = await sentInput({ senderName });
  if (expected === null) {
    expect(input.Source).toMatch(PLAIN_ADDRESS);
  } else {
    expect(input.Source.startsWith(`${expected} <`)).toBe(true);
    expect(input.Source).not.toMatch(/[\r\n]/);
  }
});

test("encodes a sender name with accents as UTF-8 words of at most 75 characters", async () => {
  const name = "Casa Ébène Côte d'Azur ".repeat(4);
  const input = await sentInput({ senderName: name });
  const words = input.Source.replace(/ <[^<>]+>$/, "").split(" ");
  expect(words.every((word) => /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/.test(word) && word.length <= 75)).toBe(true);
  const decoded = words.map((word) => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("");
  expect(decoded).toBe(name.replace(/\s+/g, " ").trim().slice(0, 64).trim());
});

test.each([
  ["no address", "not an email"],
  ["two addresses", "a@example.com, b@example.com"],
  ["a header break", "a@example.com\r\nBcc: b@example.com"],
  ["a list", ["a@example.com"]],
])("sends without reply-to when it is %s", async (_, replyTo) => {
  const input = await sentInput({ replyTo });
  expect(input).not.toHaveProperty("ReplyToAddresses");
});

test("cuts a long sender name without breaking a character in two", async () => {
  const input = await sentInput({ senderName: `${"a".repeat(63)}\u{1F3E1} Villa` });
  const words = input.Source.replace(/ <[^<>]+>$/, "").split(" ");
  const decoded = words.map((word) => Buffer.from(word.slice(10, -2), "base64").toString("utf8")).join("");
  expect(decoded).toBe(`${"a".repeat(63)}\u{1F3E1}`);
});
