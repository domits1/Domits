import { EntitySchema } from "typeorm";

export const Booking = new EntitySchema({
  name: "Booking",
  tableName: "booking",
  columns: {
    id: {
      primary: true,
      type: "varchar",
      generated: false,
      nullable: false,
    },
    arrivaldate: {
      type: "bigint",
      transformer: {
        from: (value) => Number(value),
        to: (value) => value,
      },
      nullable: false,
    },
    departuredate: {
      type: "bigint",
      transformer: {
        from: (value) => Number(value),
        to: (value) => value,
      },
      nullable: false,
    },
    createdat: {
      type: "bigint",
      transformer: {
        from: (value) => Number(value),
        to: (value) => value,
      },
      nullable: false,
    },
    guestid: {
      type: "varchar",
      nullable: false,
    },
    guests: {
      type: "int",
      nullable: false,
    },
    hostid: {
      type: "varchar",
      nullable: false,
    },
    latepayment: {
      type: "boolean",
      nullable: false,
    },
    paymentid: {
      type: "varchar",
      nullable: false,
    },
    property_id: {
      type: "varchar",
      nullable: false,
    },
    status: {
      type: "varchar",
      nullable: false,
    },
    guestname: {
      type: "varchar",
      nullable: false,
    },
    hostname: {
      type: "varchar",
      nullable: false,
    },
    total_price: {
      type: "double precision",
      name: "total_price",
      nullable: true,
      default: 0,
    },
    total_price_minor: {
      type: "bigint",
      name: "total_price_minor",
      nullable: true,
      transformer: {
        from: (value) => value === null || value === undefined ? null : String(value),
        to: (value) => value,
      },
    },
    paid_at: {
      type: "bigint",
      name: "paid_at",
      nullable: true,
      select: false,
      insert: false,
      transformer: {
        from: (value) => value === null || value === undefined ? null : Number(value),
        to: (value) => value,
      },
    },
    commissionable_accommodation_cents: {
      type: "bigint",
      name: "commissionable_accommodation_cents",
      nullable: true,
      select: false,
      insert: false,
      transformer: {
        from: (value) => value === null || value === undefined ? null : String(value),
        to: (value) => value,
      },
    },
    commission_rate: {
      type: "numeric",
      name: "commission_rate",
      precision: 5,
      scale: 4,
      nullable: true,
      select: false,
      insert: false,
    },
    commission_amount_cents: {
      type: "bigint",
      name: "commission_amount_cents",
      nullable: true,
      select: false,
      insert: false,
      transformer: {
        from: (value) => value === null || value === undefined ? null : String(value),
        to: (value) => value,
      },
    },
    commission_annual_revenue_cents: {
      type: "bigint",
      name: "commission_annual_revenue_cents",
      nullable: true,
      select: false,
      insert: false,
      transformer: {
        from: (value) => value === null || value === undefined ? null : String(value),
        to: (value) => value,
      },
    },
    commission_year: {
      type: "integer",
      name: "commission_year",
      nullable: true,
      select: false,
      insert: false,
    },
    cancellation_policy: {
      type: "varchar",
      name: "cancellation_policy",
      nullable: true,
    },
    bookingtype: {
      type: "varchar",
      nullable: true,
      default: "direct",
    },
    refunded_amount: {
      type: "bigint",
      name: "refunded_amount",
      nullable: true,
      default: 0,
    },
    refund_requested_amount: {
      type: "bigint",
      name: "refund_requested_amount",
      nullable: true,
      transformer: {
        from: (value) => value === null || value === undefined ? null : String(value),
        to: (value) => value,
      },
    },
    stripe_refund_id: {
      type: "varchar",
      name: "stripe_refund_id",
      nullable: true,
    },
    refund_error: {
      type: "text",
      name: "refund_error",
      nullable: true,
    },
    refund_status: {
      type: "varchar",
      name: "refund_status",
      nullable: true,
    },
    booking_source: {
      type: "varchar",
      name: "booking_source",
      nullable: true,
    },
    site_id: {
      type: "varchar",
      name: "site_id",
      nullable: true,
    },
    guest_email: {
      type: "varchar",
      name: "guest_email",
      nullable: true,
    },
    public_booking_ref: {
      type: "varchar",
      name: "public_booking_ref",
      nullable: true,
    },
    idempotency_key: {
      type: "varchar",
      name: "idempotency_key",
      nullable: true,
    },
    checked_out_at: {
      type: "bigint",
      name: "checked_out_at",
      transformer: {
        from: (value) => value !== null && value !== undefined ? Number(value) : null,
        to: (value) => value,
      },
      nullable: true,
    },
    special_request: {
      type: "text",
      name: "special_request",
      nullable: true,
    },
    guest_phone: {
      type: "varchar",
      name: "guest_phone",
      nullable: true,
      select: false,
      insert: false,
    },
    house_rules_accepted_at: {
      type: "bigint",
      name: "house_rules_accepted_at",
      transformer: {
        from: (value) => value !== null && value !== undefined ? Number(value) : null,
        to: (value) => value,
      },
      nullable: true,
      select: false,
      insert: false,
    },
    cancelled_at: {
      type: "bigint",
      name: "cancelled_at",
      transformer: {
        from: (value) => value !== null && value !== undefined ? Number(value) : null,
        to: (value) => value,
      },
      nullable: true,
    },
    // ISO 4217 code of total_price, for bookings imported from a channel in another currency (#3583).
    // Empty means euros: every booking from before this column, and every Domits booking.
    currency: {
      type: "varchar",
      length: 3,
      name: "currency",
      nullable: true,
    },
  },
});
