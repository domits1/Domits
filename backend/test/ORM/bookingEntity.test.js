import { describe, expect, it } from "@jest/globals";
import { DataSource } from "typeorm";
import { Booking } from "database/models/Booking";
import { extractAddColumnNames, extractCreateTableColumns, loadMigrationSql, loadSchemaSql, sorted } from "./schemaSql";

const CATALOG_COLUMNS = [
  "id",
  "arrivaldate",
  "departuredate",
  "createdat",
  "guestid",
  "guests",
  "hostid",
  "latepayment",
  "paymentid",
  "property_id",
  "status",
  "guestname",
  "hostname",
  "cancellation_policy",
  "bookingtype",
  "refunded_amount",
  "stripe_refund_id",
  "refund_error",
  "refund_status",
  "total_price",
  "booking_source",
  "site_id",
  "guest_email",
  "public_booking_ref",
  "idempotency_key",
  "checked_out_at",
  "special_request",
  "cancelled_at",
  "currency",
  "total_price_minor",
  "refund_requested_amount",
  "guest_phone",
  "house_rules_accepted_at",
  "paid_at",
  "commissionable_accommodation_cents",
  "commission_rate",
  "commission_amount_cents",
  "commission_annual_revenue_cents",
  "commission_year",
];

const CATALOG_NOT_NULL_COLUMNS = [
  "id",
  "arrivaldate",
  "departuredate",
  "createdat",
  "guestid",
  "guests",
  "hostid",
  "latepayment",
  "paymentid",
  "property_id",
  "status",
  "guestname",
  "hostname",
];

const DIRECT_BOOKING_WEBSITE_COLUMNS = ["booking_source", "site_id", "guest_email", "public_booking_ref", "idempotency_key"];

const loadBookingMetadata = async () => {
  const dataSource = new DataSource({
    type: "postgres",
    host: "localhost",
    username: "test",
    password: "test",
    database: "test",
    entities: [Booking],
  });
  await dataSource.buildMetadatas();
  return dataSource.getMetadata(Booking);
};

describe("Booking entity", () => {
  it("maps exactly the columns present on the booking table", async () => {
    const metadata = await loadBookingMetadata();
    expect(metadata.tableName).toBe("booking");
    expect(sorted(metadata.columns.map((column) => column.databaseName))).toEqual(sorted(CATALOG_COLUMNS));
  });

  it("uses id as the only primary column", async () => {
    const metadata = await loadBookingMetadata();
    expect(metadata.primaryColumns.map((column) => column.databaseName)).toEqual(["id"]);
  });

  it("declares NOT NULL only where the table does", async () => {
    const metadata = await loadBookingMetadata();
    const notNullColumns = metadata.columns.filter((column) => !column.isNullable).map((column) => column.databaseName);
    expect(sorted(notNullColumns)).toEqual(sorted(CATALOG_NOT_NULL_COLUMNS));
  });

  it("maps the direct booking website columns as nullable varchar with no default", async () => {
    const metadata = await loadBookingMetadata();
    DIRECT_BOOKING_WEBSITE_COLUMNS.forEach((columnName) => {
      const column = metadata.findColumnWithDatabaseName(columnName);
      expect(column).toBeDefined();
      expect(column.type).toBe("varchar");
      expect(column.isNullable).toBe(true);
      expect(column.default).toBeUndefined();
    });
  });

  // An empty currency means euros, so the bookings from before that column keep showing in euros (#3583).
  it.each(["refund_status", "currency"])("maps %s as a nullable varchar with no default", async (columnName) => {
    const metadata = await loadBookingMetadata();
    const column = metadata.findColumnWithDatabaseName(columnName);
    expect(column).toBeDefined();
    expect(column.type).toBe("varchar");
    expect(column.isNullable).toBe(true);
    expect(column.default).toBeUndefined();
  });

  it("limits currency to a 3-letter ISO code", async () => {
    const metadata = await loadBookingMetadata();
    expect(metadata.findColumnWithDatabaseName("currency").length).toBe("3");
  });

  it("reads cancelled_at as a number and keeps an empty one empty", async () => {
    const metadata = await loadBookingMetadata();
    const { transformer } = metadata.findColumnWithDatabaseName("cancelled_at");
    expect(transformer.from("1792281600000")).toBe(1792281600000);
    expect(transformer.from(null)).toBeNull();
  });

  it("keeps Direct Booking commission columns out of default reads and inserts until runtime activation", async () => {
    const dataSource = new DataSource({ type: "postgres", entities: [Booking] });
    await dataSource.buildMetadatas();
    const metadata = await loadBookingMetadata();
    const commissionColumns = [
      "paid_at",
      "commissionable_accommodation_cents",
      "commission_rate",
      "commission_amount_cents",
      "commission_annual_revenue_cents",
      "commission_year",
    ];

    commissionColumns.forEach((columnName) => {
      const column = metadata.findColumnWithDatabaseName(columnName);
      expect(column.isSelect).toBe(false);
      expect(column.isInsert).toBe(false);
    });

    const defaultRead = dataSource.getRepository(Booking).createQueryBuilder("booking").getQuery();
    const values = {
      id: "booking-1",
      paid_at: 1796729066000,
      commissionable_accommodation_cents: "100000",
      commission_rate: 0.049,
      commission_amount_cents: "4900",
      commission_annual_revenue_cents: "100000",
      commission_year: 2026,
    };
    const defaultInsert = dataSource.createQueryBuilder()
      .insert()
      .into(Booking, Object.keys(values))
      .values(values)
      .getQuery();

    commissionColumns.forEach((columnName) => {
      expect(defaultRead).not.toContain(columnName);
      expect(defaultInsert).not.toContain(columnName);
    });
  });

  it.each(["total_price_minor", "refund_requested_amount"])(
    "does not declare a database default for nullable money field %s",
    async (columnName) => {
      const metadata = await loadBookingMetadata();
      const column = metadata.findColumnWithDatabaseName(columnName);
      expect(column.isNullable).toBe(true);
      expect(column.default).toBeUndefined();
    }
  );

  it.todo("declares no column defaults that the booking table does not have (total_price, refunded_amount, bookingtype)");

  it("maps Direct Booking commission fields and paid_at with safe database types", async () => {
    const metadata = await loadBookingMetadata();
    const paidAt = metadata.findColumnWithDatabaseName("paid_at");
    expect(paidAt.type).toBe("bigint");
    expect(paidAt.isNullable).toBe(true);
    expect(paidAt.transformer.from("1796729066000")).toBe(1796729066000);
    expect(paidAt.transformer.from(null)).toBeNull();

    ["commissionable_accommodation_cents", "commission_amount_cents", "commission_annual_revenue_cents"].forEach((name) => {
      const column = metadata.findColumnWithDatabaseName(name);
      expect(column.type).toBe("bigint");
      expect(column.isNullable).toBe(true);
      expect(column.transformer.from("12345")).toBe("12345");
      expect(column.transformer.from(null)).toBeNull();
    });

    const rate = metadata.findColumnWithDatabaseName("commission_rate");
    expect(rate.type).toBe("numeric");
    expect(rate.precision).toBe(5);
    expect(rate.scale).toBe(4);
    expect(rate.isNullable).toBe(true);
    expect(metadata.findColumnWithDatabaseName("commission_year").type).toBe("integer");
  });

  it.each(["total_price_minor", "refund_requested_amount"])(
    "maps %s as a nullable BIGINT and preserves its integer string",
    async (columnName) => {
      const metadata = await loadBookingMetadata();
      const column = metadata.findColumnWithDatabaseName(columnName);
      expect(column.type).toBe("bigint");
      expect(column.isNullable).toBe(true);
      expect(column.transformer.from("12345")).toBe("12345");
      expect(column.transformer.from(null)).toBeNull();
    }
  );
});

// New mapped fields stay hidden until their schema migration has been verified in both booking schemas.
describe("booking column migrations", () => {
  it.each([
    ["20261030_booking_cancelled_at.sql", "cancelled_at BIGINT"],
    ["20261110_booking_refund_status.sql", "refund_status VARCHAR(32)"],
    ["20261113_booking_currency.sql", "currency VARCHAR(3)"],
    ["20261124_booking_money_fields.sql", "total_price_minor BIGINT"],
    ["20261124_booking_money_fields.sql", "refund_requested_amount BIGINT"],
    ["20261208_direct_booking_commission.sql", "paid_at BIGINT"],
    ["20261208_direct_booking_commission.sql", "commissionable_accommodation_cents BIGINT"],
    ["20261208_direct_booking_commission.sql", "commission_rate NUMERIC(5, 4)"],
    ["20261208_direct_booking_commission.sql", "commission_amount_cents BIGINT"],
    ["20261208_direct_booking_commission.sql", "commission_annual_revenue_cents BIGINT"],
    ["20261208_direct_booking_commission.sql", "commission_year INTEGER"],
    ["20261201_booking_request_guest_details.sql", "guest_phone VARCHAR(32)"],
    ["20261201_booking_request_guest_details.sql", "house_rules_accepted_at BIGINT"],
  ])("%s adds %s to both booking schemas", (fileName, columnDefinition) => {
    const sql = loadMigrationSql(fileName);
    ["test", "main"].forEach((schema) => {
      expect(sql).toContain(`ALTER TABLE ${schema}.booking ADD COLUMN IF NOT EXISTS ${columnDefinition};`);
    });
  });
});

describe("the booking request columns before their migration", () => {
  const REQUEST_COLUMNS = /guest_phone|house_rules_accepted_at/;
  const loadDataSource = async () => {
    const dataSource = new DataSource({ type: "postgres", entities: [Booking] });
    await dataSource.buildMetadatas();
    return dataSource;
  };

  it("stays out of every ordinary read and insert of a booking", async () => {
    const dataSource = await loadDataSource();
    const values = { id: "booking-1", guest_phone: "+31 6 1234 5678", house_rules_accepted_at: 1792281600000 };

    expect(dataSource.getRepository(Booking).createQueryBuilder("booking").getQuery()).not.toMatch(REQUEST_COLUMNS);
    expect(dataSource.createQueryBuilder().insert().into(Booking).values(values).getQuery()).not.toMatch(REQUEST_COLUMNS);
    expect(
      dataSource.createQueryBuilder().update(Booking).set({ status: "Accepted" }).where("id = :id", values).getQuery()
    ).not.toMatch(REQUEST_COLUMNS);
  });

  it("is read and written only where a query names it", async () => {
    const dataSource = await loadDataSource();
    const values = { id: "booking-1", guest_phone: "+31 6 1234 5678", house_rules_accepted_at: 1792281600000 };
    const read = dataSource
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .addSelect(["booking.guest_phone", "booking.house_rules_accepted_at"])
      .getQuery();
    const insert = dataSource.createQueryBuilder().insert().into(Booking, Object.keys(values)).values(values).getQuery();

    [read, insert].forEach((sql) => {
      expect(sql).toContain("guest_phone");
      expect(sql).toContain("house_rules_accepted_at");
    });
  });
});

describe("schema.psql booking blocks", () => {
  it("declares the same columns as the entity for main.booking", async () => {
    const metadata = await loadBookingMetadata();
    const entityColumns = metadata.columns.map((column) => column.databaseName);
    expect(sorted(extractCreateTableColumns(loadSchemaSql(), "main.booking"))).toEqual(sorted(entityColumns));
  });

  it("declares the same columns as the entity for test.booking, including appended ALTERs", async () => {
    const metadata = await loadBookingMetadata();
    const entityColumns = metadata.columns.map((column) => column.databaseName);
    const sql = loadSchemaSql();
    const testColumns = [...extractCreateTableColumns(sql, "test.booking"), ...extractAddColumnNames(sql, "test.booking")];
    expect(sorted(testColumns)).toEqual(sorted(entityColumns));
  });

  it("declares the unique indexes on public_booking_ref and idempotency_key for both schemas", () => {
    const sql = loadSchemaSql();
    expect(sql).toMatch(/CREATE UNIQUE INDEX ASYNC booking_public_booking_ref_unique ON main\.booking \(public_booking_ref\);/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX ASYNC booking_idempotency_key_unique ON main\.booking \(idempotency_key\);/);
    expect(sql).toMatch(
      /CREATE UNIQUE INDEX ASYNC booking_public_booking_ref_unique_test ON test\.booking \(public_booking_ref\);/
    );
    expect(sql).toMatch(/CREATE UNIQUE INDEX ASYNC booking_idempotency_key_unique_test ON test\.booking \(idempotency_key\);/);
  });
});
