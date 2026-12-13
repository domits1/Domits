jest.mock("database/models/Booking", () => ({ Booking: { name: "Booking" } }));
jest.mock("stripe", () => jest.fn().mockImplementation((secret) => ({ secret })));

import { Booking } from "database/models/Booking";
import Stripe from "stripe";
import { createStripeClient, processBackfillRows, updateBookingMinorUnits } from "../../scripts/lib/backfillCli.js";

describe("backfill CLI utilities", () => {
  const makeClient = (affected) => {
    const query = {};
    query.update = jest.fn(() => query);
    query.set = jest.fn(() => query);
    query.where = jest.fn(() => query);
    query.andWhere = jest.fn(() => query);
    query.execute = jest.fn().mockResolvedValue({ affected });
    return { client: { createQueryBuilder: jest.fn(() => query) }, query };
  };

  test("uses the configured Stripe secret to create the shared client", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_configured";

    await createStripeClient();

    expect(Stripe).toHaveBeenCalledWith("sk_test_configured");
    delete process.env.STRIPE_SECRET_KEY;
  });

  test("counts an update only when the conditional update affects a row", async () => {
    const { client, query } = makeClient(1);
    const booking = { id: "booking-1" };

    await expect(updateBookingMinorUnits(client, booking, { total_price_minor: "1250" })).resolves.toBe("updated");
    expect(query.update).toHaveBeenCalledWith(Booking);
    expect(query.where).toHaveBeenCalledWith("id = :id", { id: "booking-1" });
    expect(query.andWhere).toHaveBeenCalledWith("total_price_minor IS NULL");
  });

  test("does not report an update when a concurrent change made the row ineligible", async () => {
    const { client } = makeClient(0);

    await expect(
      updateBookingMinorUnits(client, { id: "booking-2" }, { total_price_minor: "1250" })
    ).resolves.toBe("skipped");
  });

  test("keeps the payment ID guard for direct booking updates", async () => {
    const { client, query } = makeClient(1);

    await updateBookingMinorUnits(client, { id: "booking-3" }, { total_price_minor: "1250" }, "pi_expected");

    expect(query.andWhere).toHaveBeenCalledWith("paymentid = :paymentId", { paymentId: "pi_expected" });
  });

  test("processes rows sequentially and keeps dry-run counts distinct from writes", async () => {
    const order = [];
    const counts = { updated: 0, wouldUpdate: 0, skipped: 0, errors: 0 };

    await processBackfillRows(
      [{ id: "one" }, { id: "two" }, { id: "three" }, { id: "four" }],
      async ({ id }) => {
        order.push(id);
        return { one: "updated", two: "wouldUpdate", three: "skipped", four: "error" }[id];
      },
      counts,
      { successResult: "updated", previewResult: "wouldUpdate" }
    );

    expect(order).toEqual(["one", "two", "three", "four"]);
    expect(counts).toEqual({ updated: 1, wouldUpdate: 1, skipped: 1, errors: 1 });
  });

  test("maps refund success to a reconciled count", async () => {
    const counts = { reconciled: 0, wouldReconcile: 0, skipped: 0, errors: 0 };

    await processBackfillRows(
      [{ id: "one" }, { id: "two" }],
      async ({ id }) => (id === "one" ? "verified" : "wouldReconcile"),
      counts,
      { successResult: "verified", successCount: "reconciled", previewResult: "wouldReconcile" }
    );

    expect(counts).toEqual({ reconciled: 1, wouldReconcile: 1, skipped: 0, errors: 0 });
  });
});
