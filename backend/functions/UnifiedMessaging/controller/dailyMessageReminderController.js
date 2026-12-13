import DailyMessageReminder from "../business/dailyMessageReminder.js";

export default class DailyMessageReminderController {
  constructor(reminder = new DailyMessageReminder()) {
    this.reminder = reminder;
  }

  async run(context) {
    const timeLeft = () => context?.getRemainingTimeInMillis?.() ?? Infinity;
    try {
      return { statusCode: 200, response: await this.reminder.run({ timeLeft }) };
    } catch (error) {
      console.error(
        JSON.stringify({ event: "DAILY_MESSAGE_REMINDER_FAILED", code: error?.code || error?.name || "UNKNOWN" })
      );
      return { statusCode: 500, response: "Internal Server Error" };
    }
  }
}
