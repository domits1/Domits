import DailyMessageReminderController from "./dailyMessageReminderController.js";

describe("DailyMessageReminderController", () => {
  let logged;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  test("runs the reminder with the time the Lambda has left", async () => {
    const reminder = { run: jest.fn(async ({ timeLeft }) => ({ timeLeft: timeLeft() })) };

    const result = await new DailyMessageReminderController(reminder).run({ getRemainingTimeInMillis: () => 42000 });

    expect(result).toEqual({ statusCode: 200, response: { timeLeft: 42000 } });
  });

  test("runs without a time limit when there is no Lambda context", async () => {
    const reminder = { run: jest.fn(async ({ timeLeft }) => ({ timeLeft: timeLeft() })) };

    const result = await new DailyMessageReminderController(reminder).run();

    expect(result.response.timeLeft).toBe(Infinity);
  });

  test("logs a run that cannot start and answers 500 without details", async () => {
    const reminder = {
      run: jest.fn(async () => Promise.reject(Object.assign(new Error("db down"), { code: "ECONNRESET" }))),
    };

    const result = await new DailyMessageReminderController(reminder).run();

    expect(result).toEqual({ statusCode: 500, response: "Internal Server Error" });
    expect(JSON.parse(logged.mock.calls[0][0])).toEqual({ event: "DAILY_MESSAGE_REMINDER_FAILED", code: "ECONNRESET" });
  });
});
