import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { handler } from "../../functions/General-Bookings-CRUD-Bookings-develop/index.js";
import ReservationController from "../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js";

jest.mock("@aws-sdk/credential-provider-node", () => ({
  fromIni: jest.fn().mockReturnValue(() => Promise.resolve({ accessKeyId: "fake", secretAccessKey: "fake" })),
}));

const SCHEDULED_EVENT = {
  version: "0",
  id: "event-1",
  "detail-type": "Scheduled Event",
  source: "aws.events",
  time: "2026-12-07T12:00:00Z",
  resources: ["arn:aws:events:eu-north-1:000000000000:rule/booking-expiry"],
  detail: {},
};

describe("booking expiry routing", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("runs the expiry when the EventBridge schedule calls the Lambda", async () => {
    const spy = jest
      .spyOn(ReservationController.prototype, "expireOverdueBookings")
      .mockResolvedValue({ expired: 2, skipped: 0, failed: 0 });

    const response = await handler(SCHEDULED_EVENT);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(response).toEqual({ expired: 2, skipped: 0, failed: 0 });
  });

  it("does not run the expiry for an API request that copies the schedule fields", async () => {
    const spy = jest.spyOn(ReservationController.prototype, "expireOverdueBookings");
    jest.spyOn(ReservationController.prototype, "read").mockResolvedValue({ statusCode: 200, response: {} });

    await handler({ ...SCHEDULED_EVENT, httpMethod: "GET", queryStringParameters: { readType: "guest" }, headers: {} });

    expect(spy).not.toHaveBeenCalled();
  });
});
