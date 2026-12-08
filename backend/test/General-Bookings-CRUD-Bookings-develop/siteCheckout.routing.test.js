import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { handler } from "../../functions/General-Bookings-CRUD-Bookings-develop/index.js";
import ReservationController from "../../functions/General-Bookings-CRUD-Bookings-develop/controller/reservationController.js";

jest.mock("@aws-sdk/credential-provider-node", () => ({
  fromIni: jest.fn().mockReturnValue(() => Promise.resolve({ accessKeyId: "fake", secretAccessKey: "fake" })),
}));

const SUMMARY = { enabled: true, checked: 1, paid: 1, expired: 0, skipped: 0, errors: 0 };

describe("scheduled website checkout run", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("runs the reconcile for the scheduled event and returns its summary", async () => {
    const spy = jest.spyOn(ReservationController.prototype, "reconcileSiteCheckouts").mockResolvedValue(SUMMARY);

    await expect(handler({ action: "reconcileSiteCheckouts" })).resolves.toEqual(SUMMARY);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("never runs it for an API request that names the action", async () => {
    const spy = jest.spyOn(ReservationController.prototype, "reconcileSiteCheckouts").mockResolvedValue(SUMMARY);
    jest.spyOn(ReservationController.prototype, "patch").mockResolvedValue({ statusCode: 400, response: {} });

    await handler({
      httpMethod: "PATCH",
      body: JSON.stringify({ action: "reconcileSiteCheckouts" }),
      queryStringParameters: { action: "reconcileSiteCheckouts" },
    });

    expect(spy).not.toHaveBeenCalled();
  });

  it("hands the run to the reconcile service", async () => {
    const run = jest.fn(async () => SUMMARY);
    const controller = new ReservationController({ siteCheckoutReconcileService: { run } });

    await expect(controller.reconcileSiteCheckouts()).resolves.toEqual(SUMMARY);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
