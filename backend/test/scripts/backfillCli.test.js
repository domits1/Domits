jest.mock("database/models/Booking", () => ({ Booking: { name: "Booking" } }));

import { Booking } from "database/models/Booking";
import { updateBookingMinorUnits } from "../../scripts/lib/backfillCli.js";

describe("updateBookingMinorUnits", () => {
  const makeClient = (affected) => {
    const query = {};
    query.update = jest.fn(() => query);
    query.set = jest.fn(() => query);
    query.where = jest.fn(() => query);
    query.andWhere = jest.fn(() => query);
    query.execute = jest.fn().mockResolvedValue({ affected });
    return { client: { createQueryBuilder: jest.fn(() => query) }, query };
  };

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
});
