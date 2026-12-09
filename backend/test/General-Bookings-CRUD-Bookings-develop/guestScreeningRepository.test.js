jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("database").default;
const { DataSource, SelectQueryBuilder } = require("typeorm");
const { Booking } = require("database/models/Booking");
const { GuestRiskAssessment } = require("database/models/unified/integrations/GuestRiskAssessment");
const { GuestScreeningRepository } = require("../../functions/General-Bookings-CRUD-Bookings-develop/data/guestScreeningRepository.js");

const ROWS = [{ id: "truvi:booking-1", bookingId: "booking-1", status: "FLAGGED", flaggedReason: "Invalid Email" }];

let read;
let query;

beforeAll(async () => {
  const database = new DataSource({ type: "postgres", schema: "main", entities: [Booking, GuestRiskAssessment] });
  await database.buildMetadatas();
  Database.getInstance.mockResolvedValue(database);
});

beforeEach(() => {
  query = null;
  read = jest.spyOn(SelectQueryBuilder.prototype, "getMany").mockImplementation(async function () {
    query = this;
    return ROWS;
  });
});

afterEach(() => read.mockRestore());

describe("reading the Truvi results of a host", () => {
  test("reads the Truvi rows of the bookings of these properties only", async () => {
    const rows = await new GuestScreeningRepository().listByPropertyIds(["property-1", "property-2"]);

    expect(rows).toBe(ROWS);
    const [sql, parameters] = query.getQueryAndParameters();
    expect(sql).toContain('FROM "main"."guest_risk_assessment" "assessment"');
    expect(sql).toContain('INNER JOIN "main"."booking" "booking" ON "booking"."id" = "assessment"."bookingid"');
    expect(sql).toContain('"assessment"."provider" = $1');
    expect(sql).toContain('"booking"."property_id" IN ($2, $3)');
    expect(parameters).toEqual(["truvi", "property-1", "property-2"]);
  });

  test("leaves out the columns the host does not need", async () => {
    await new GuestScreeningRepository().listByPropertyIds(["property-1"]);

    const sql = query.getQuery();
    const selected = sql.slice(0, sql.indexOf(" FROM "));
    expect(selected).toContain('"flaggedreason"');
    expect(selected).not.toMatch(/errormessage|providerassessmentid|failedattempts/);
  });

  test("does not query for a host without properties", async () => {
    expect(await new GuestScreeningRepository().listByPropertyIds([])).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });
});
