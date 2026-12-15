import { handler } from "../index.js";

const SCHEDULE_EVENT = { source: "domits.unified-messaging", action: "SEND_DAILY_MESSAGE_REMINDERS" };

describe("daily message reminder schedule", () => {
  const saved = process.env.DAILY_MESSAGE_REMINDER_ENABLED;

  beforeEach(() => {
    delete process.env.DAILY_MESSAGE_REMINDER_ENABLED;
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (saved === undefined) delete process.env.DAILY_MESSAGE_REMINDER_ENABLED;
    else process.env.DAILY_MESSAGE_REMINDER_ENABLED = saved;
  });

  test("runs the reminder for the scheduled event and does nothing while it is switched off", async () => {
    const response = await handler(SCHEDULE_EVENT);

    expect(response.statusCode).toBe(200);
    expect(JSON.parse(response.body)).toEqual({ hosts: 0, emailed: 0, failed: 0, notReached: 0 });
  });

  test("cannot be started through the public API", async () => {
    const response = await handler({
      httpMethod: "POST",
      path: "/default/daily-message-reminders",
      body: JSON.stringify(SCHEDULE_EVENT),
    });

    expect(response.statusCode).toBe(404);
  });
});
