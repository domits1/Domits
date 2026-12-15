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
