jest.mock("@aws-sdk/client-ses", () => ({
  SESClient: jest.fn(() => ({ send: jest.fn() })),
  SendEmailCommand: jest.fn(input => ({ input })),
}), { virtual: true });

import { SESClient } from "@aws-sdk/client-ses";
import { handler } from "../../infrastructure/EmailNotificationService-source/index.mjs";

const body = { toEmail: "guest@example.com", subject: "Review your stay", body: "Plain text invitation" };
const client = () => SESClient.mock.results[0].value;
afterEach(() => { client().send.mockReset(); jest.restoreAllMocks(); });

test("logs a dependency failure but returns only a generic message", async () => {
  const error = Object.assign(new Error("Sensitive provider details for guest@example.com"), {
    name: "MessageRejected",
    $metadata: { requestId: "request-1" },
  });
  client().send.mockRejectedValue(error);
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  const response = await handler({ body });
  expect(response.statusCode).toBe(500);
  expect(JSON.parse(response.body)).toEqual({ message: "Failed to send email." });
  expect(response.body).not.toContain(error.message);
  expect(log).toHaveBeenCalledWith("Error sending email:", { code: "MessageRejected", requestId: "request-1" });
});

test.each([undefined, "<p>HTML invitation</p>"])("preserves successful delivery payload with optional HTML %s", async htmlBody => {
  client().send.mockResolvedValue({});
  expect((await handler({ body: JSON.stringify({ ...body, htmlBody }) })).statusCode).toBe(200);
  const { input } = client().send.mock.calls[0][0];
  expect(input.Message.Body.Text.Data).toBe(body.body);
  expect(input.Message.Body.Html?.Data).toBe(htmlBody);
});

test("sends answers to the reply address when there is one", async () => {
  client().send.mockResolvedValue({});
  expect((await handler({ body: { ...body, replyTo: "abc@reply.example.com" } })).statusCode).toBe(200);
  expect(client().send.mock.calls[0][0].input.ReplyToAddresses).toEqual(["abc@reply.example.com"]);
});

test.each([undefined, "", " "])("sets no reply address for %p", async replyTo => {
  client().send.mockResolvedValue({});
  await handler({ body: { ...body, replyTo } });
  expect(client().send.mock.calls[0][0].input).not.toHaveProperty("ReplyToAddresses");
});

test("refuses a reply address that is not a string", async () => {
  const response = await handler({ body: { ...body, replyTo: ["abc@reply.example.com"] } });
  expect(response.statusCode).toBe(400);
  expect(client().send).not.toHaveBeenCalled();
});
