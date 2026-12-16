jest.mock("database", () => ({ __esModule: true, default: { getInstance: jest.fn() } }));
import Database from "database";
import { Booking } from "database/models/Booking";
import { DataSource, UpdateQueryBuilder } from "typeorm";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ReservationRepository from "../../functions/General-Bookings-CRUD-Bookings-develop/data/reservationRepository.js";

const driver = `const { DatabaseSync } = require('node:sqlite');
  const [file, sql, values, mode] = JSON.parse(process.argv[1]);
  const db = new DatabaseSync(file);
  const result = mode === 'ddl' ? db.exec(sql) : mode === 'rows'
    ? db.prepare(sql.replace(/\\$\\d+/g, '?')).all(...values)
    : db.prepare(sql.replace(/\\$\\d+/g, '?')).run(...values);
  console.log(JSON.stringify(result ?? null)); db.close();`;

const SUCCEEDED = {
  requestedAmount: 50000,
  refundedAmount: 50000,
  stripeRefundId: "re_1",
  refundError: null,
  refundStatus: "refunded",
};
const LOST = {
  requestedAmount: 100000,
  stripeRefundId: null,
  refundError: "Keys for idempotent requests can only be used with the same parameters they were first used with.",
  refundStatus: "unknown",
};

describe("recording the refund of a cancelled booking", () => {
  let directory, file;
  const run = (sql, values = [], mode = "rows") =>
    JSON.parse(
      execFileSync(process.execPath, ["-e", driver, JSON.stringify([file, sql, values, mode])], {
        encoding: "utf8",
        env: { ...process.env, NODE_NO_WARNINGS: "1" },
      })
    );
  const storedRow = () => run("SELECT * FROM booking WHERE id = ?", ["booking-1"])[0];

  beforeEach(async () => {
    directory = mkdtempSync(join(tmpdir(), "refund-record-"));
    file = join(directory, "bookings.sqlite");
    run(
      "CREATE TABLE booking (id TEXT PRIMARY KEY, refund_requested_amount INTEGER, refunded_amount INTEGER, stripe_refund_id TEXT, refund_error TEXT, refund_status TEXT)",
      [],
      "ddl"
    );
    run("INSERT INTO booking (id) VALUES (?)", ["booking-1"], "run");
    const source = new DataSource({ type: "postgres", entities: [Booking] });
    await source.buildMetadatas();
    jest.spyOn(UpdateQueryBuilder.prototype, "execute").mockImplementation(async function () {
      const [sql, parameters] = this.getQueryAndParameters();
      return { affected: run(sql, parameters, "run").changes };
    });
    Database.getInstance.mockResolvedValue({
      createQueryBuilder: () => source.createQueryBuilder(),
      getRepository: () => ({ createQueryBuilder: () => ({ where: () => ({ getOne: async () => storedRow() }) }) }),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  test.each([
    ["the losing attempt is saved last", [SUCCEEDED, LOST]],
    ["the losing attempt is saved first", [LOST, SUCCEEDED]],
  ])("keeps the successful refund when %s", async (_case, attempts) => {
    const repository = new ReservationRepository();

    for (const attempt of attempts) {
      await repository.recordGuestRefund("booking-1", attempt);
    }

    expect(storedRow()).toEqual({
      id: "booking-1",
      refund_requested_amount: 50000,
      refunded_amount: 50000,
      stripe_refund_id: "re_1",
      refund_error: null,
      refund_status: "refunded",
    });
  });
});
