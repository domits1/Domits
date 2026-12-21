import Database from "database";
import { randomUUID } from "node:crypto";
import LambdaRepository from "./lambdaRepository.js";
import CreateDate from "../business/model/createDate.js";
import UnableToSearch from "../util/exception/UnableToSearch.js";
import NotFoundException from "../util/exception/NotFoundException.js";
import Forbidden from "../util/exception/Forbidden.js";
import ConflictException from "../util/exception/ConflictException.js";
import { Booking } from "database/models/Booking";
import { Property_Rule } from "database/models/Property_Rule";
import { withDsqlRetry } from "../.shared/dsqlRetry.js";
import AriChangeFanout from "../.shared/channelManagement/services/ariChangeFanout.js";
import { bookingAvailabilityChange } from "../.shared/channelManagement/utils/channexBookingChange.js";
import { ARI_CHANGE_SOURCE } from "../.shared/channelManagement/utils/ariChangeConstants.js";
import { BookingAutomationOutbox } from "database/models/automation/BookingAutomationOutbox";
import { parseBookingDateToMs } from "../util/bookingDateParser.js";

const OWN_BOOKING_PAYMENT_READ_COLUMNS = [
  "id",
  "property_id",
  "guestid",
  "arrivaldate",
  "departuredate",
  "guests",
  "status",
];

const AWAITING_PAYMENT_STATUS = "Awaiting Payment";
const REFUNDED_STATUS = "refunded";
const REFUND_UNKNOWN_STATUS = "unknown";
const STANDALONE_SITE_SOURCE = "STANDALONE_SITE";
const EXPIRED_STATUS = "Expired";
const NON_BLOCKING_BOOKING_STATUSES = ["Failed", "Declined", "Inquiry", "Cancelled", "Canceled", EXPIRED_STATUS];
const CANCELLED_STATUS = "Cancelled";
const ALREADY_CANCELLED_STATUSES = new Set([CANCELLED_STATUS, "Canceled"]);

const cancelledBookingValues = () => ({
  status: CANCELLED_STATUS,
  cancelled_at: () => `COALESCE(cancelled_at, ${Date.now()})`,
});
const MIN_CHECK_IN_OUT_GAP_MS = 60 * 60 * 1000;
const ACCEPT_INQUIRY_MAX_ATTEMPTS = 3;
const SERIALIZATION_FAILURE_SQLSTATE = "40001";
// Everything that isn't Inquiry and isn't in NON_BLOCKING_BOOKING_STATUSES blocks a new booking
// elsewhere in this file (assertNoBookingConflict, getBlockedDatesByPropertyId). Reuse that same
// definition here instead of a second, separately-maintained list of "blocking" statuses.
const ACCEPT_INQUIRY_EXCLUDED_STATUSES = NON_BLOCKING_BOOKING_STATUSES.filter((status) => status !== "Inquiry");
export const CONFLICT_EXISTING_BOOKING = "CONFLICT_EXISTING_BOOKING";
export const STAY_CHANGED = "STAY_CHANGED";

class ReservationRepository {
  constructor({ ariChangeFanout = new AriChangeFanout() } = {}) {
    this.ariChangeFanout = ariChangeFanout;
  }

  // A booking change that opens or closes nights must reach Channex and SiteMinder, so their outbox rows
  // are saved in the same transaction (design D8). Without changes the write runs as before.
  async #saveWithOutbox(channexChanges, work, writeAutomationEvent = null) {
    const client = await Database.getInstance();
    const changes = channexChanges.filter(Boolean);
    if (!changes.length && !writeAutomationEvent) return work(client);
    return withDsqlRetry(() =>
      client.transaction(async (manager) => {
        const result = await work(manager);
        for (const change of changes) {
          await this.ariChangeFanout.enqueueAriChange(manager, change);
        }
        if (writeAutomationEvent) await writeAutomationEvent(manager);
        return result;
      })
    );
  }

  async #enqueueBookingDatesChanged(manager, bookingId) {
    const latest = await manager
      .createQueryBuilder()
      .select("MAX(event.eventVersion)", "version")
      .from(BookingAutomationOutbox, "event")
      .where("event.bookingId = :bookingId AND event.eventType = :eventType", {
        bookingId,
        eventType: "BOOKING_DATES_CHANGED",
      })
      .getRawOne();
    const changedAt = Date.now();

    await manager
      .createQueryBuilder()
      .insert()
      .into(BookingAutomationOutbox)
      .values({
        id: randomUUID(),
        bookingId,
        eventType: "BOOKING_DATES_CHANGED",
        eventVersion: Number(latest?.version || 0) + 1,
        occurredAt: changedAt,
        status: "PENDING",
        attemptCount: 0,
        failureReason: null,
        createdAt: changedAt,
        updatedAt: changedAt,
        processedAt: null,
      })
      .execute();
  }

  // ---------
  // Booking Create (auth)
  // ---------
  async addBookingToTable(
    requestBody,
    userId,
    hostId,
    cancellationPolicy,
    status = "Awaiting Payment",
    bookingType = "direct",
    channexChanges = []
  ) {
    const date = CreateDate.createUnixTime();
    const id = randomUUID();
    const tempPaymentId = randomUUID();
    const arrivalDate = parseBookingDateToMs(requestBody.general.arrivalDate, "arrivalDate");
    const departureDate = parseBookingDateToMs(requestBody.general.departureDate, "departureDate");
    await this.#saveWithOutbox(channexChanges, (manager) =>
      manager
        .createQueryBuilder()
        .insert()
        .into(Booking)
        .values({
          id: id,
          arrivaldate: arrivalDate,
          createdat: date,
          departuredate: departureDate,
          guestid: userId,
          hostid: hostId,
          hostname: "WIP-Host",
          guests: requestBody.general.guests.toString(),
          guestname: requestBody.general.guestName || requestBody.general.guestname || "Guest",
          latepayment: false,
          paymentid: "FAILED: ",
          tempPaymentId,
          property_id: requestBody.identifiers.property_Id,
          status: status,
          awaiting_payment_since: status === AWAITING_PAYMENT_STATUS ? date : null,
          bookingtype: bookingType,
        })
        .execute()
    );
    try {
      await this.getBookingById(id);
    } catch (error) {
      console.error(`During creation of the booking, verifying if the property exists failed. ${error}`);
      throw new NotFoundException("Failed to validate if booking exits.");
    }
    return {
      statusCode: 201,
      hostId: hostId,
      bookingId: id,
      propertyId: requestBody.identifiers.property_Id,
      dates: {
        arrivalDate: requestBody.general.arrivalDate,
        departureDate: requestBody.general.departureDate,
      },
    };
  }

  async assertNoBookingConflict({ propertyId, arrivalDateMs, departureDateMs, excludeBookingId = null }) {
    const client = await Database.getInstance();
    const bufferedArrivalDate = arrivalDateMs - MIN_CHECK_IN_OUT_GAP_MS;
    const bufferedDepartureDate = departureDateMs + MIN_CHECK_IN_OUT_GAP_MS;

    const query = client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.property_id = :property_id", { property_id: propertyId })
      .andWhere("booking.status NOT IN (:...excludedStatuses)", { excludedStatuses: NON_BLOCKING_BOOKING_STATUSES })
      .andWhere("booking.arrivaldate < :bufferedDepartureDate", { bufferedDepartureDate })
      .andWhere("booking.departuredate > :bufferedArrivalDate", { bufferedArrivalDate });

    if (excludeBookingId) {
      query.andWhere("booking.id != :excludeBookingId", { excludeBookingId });
    }

    const conflictCount = await query.getCount();

    if (conflictCount > 0) {
      throw new ConflictException("Selected dates are no longer available.");
    }
  }
  // ---------
  // Read bookings by propertyID
  // ---------
  async readByPropertyId(property_Id) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.property_id = :property_id", { property_id: property_Id })
      .getMany();

    if (query < 1) {
      console.error("No bookings found for property ", property_Id);
      return { response: null };
    }
    return {
      response: query,
    };
  }

  // ---------
  // Read bookings by guest_ID (gets userid from auth token)
  // ---------
  async readByGuestId(guest_Id) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.guestid = :guestid", { guestid: guest_Id })
      .getMany();

    if (!query) {
      throw new UnableToSearch();
    } else if (query.length < 1) {
      throw new NotFoundException("No booking found.");
    }
    return {
      response: query,
      statusCode: 200,
    };
  }
  // ---------
  // Read bookings by date created at + property_Id (auth-less)
  // ---------
  async readByDate(createdAt, property_id) {
    //only returns arrivaldate and departureDate
    const client = await Database.getInstance();
    const startOfDay = new Date(Number(createdAt));
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = startOfDay.getTime() + 24 * 60 * 60 * 1000;

    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")

      .select(["booking.arrivaldate", "booking.departuredate", "booking.cancellation_policy"])
      .where("booking.property_id = :property_id", { property_id: property_id })
      .andWhere("booking.createdat >= :startOfDay", { startOfDay: startOfDay.getTime() })
      .andWhere("booking.createdat < :endOfDay", { endOfDay })

      .getMany();
    if (!query) {
      throw new UnableToSearch();
    } else if (query.length < 1) {
      throw new NotFoundException("No booking found.");
    }
    return {
      response: query,
      statusCode: 200,
    };
  }
  // ---------
  // Read bookings by payment_Id (auth)
  // ---------

  async readOwnBookingsByPaymentId(paymentID, userId) {
    const client = await Database.getInstance();
    const bookings = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .select(OWN_BOOKING_PAYMENT_READ_COLUMNS.map((column) => `booking.${column}`))
      .where("booking.paymentid = :paymentid", { paymentid: paymentID })
      .andWhere("(booking.guestid = :userId OR booking.hostid = :userId)", { userId })
      .getMany();

    if (bookings.length < 1) {
      throw new NotFoundException("No booking found.");
    }
    return {
      response: bookings,
      statusCode: 200,
    };
  }

  // ---------
  // Read bookings by HostID
  // ---------
  async readByHostId(host_Id) {
    this.lambdaRepository = new LambdaRepository();
    const propertiesOutput = await this.lambdaRepository.getPropertiesFromHostId(host_Id);
    const properties = propertiesOutput.map((item) => ({
      id: item.id,
      title: item.title,
      rate: item.rate,
      city: item.city,
      country: item.country,
      rules: item.rules || [],
    }));

    const client = await Database.getInstance();

    const buildPropertyRules = (bookings, fallbackRules = []) => {
      const joinedRules = bookings.flatMap((booking) => booking.rules || []);
      const uniqueRules = joinedRules.filter(
        (rule, index, list) =>
          list.findIndex(
            (candidate) => candidate?.rule === rule?.rule && String(candidate?.value) === String(rule?.value)
          ) === index
      );

      return uniqueRules.length > 0 ? uniqueRules : fallbackRules;
    };

    const propertyIds = properties.map((property) => property.id);
    const bookings = propertyIds.length
      ? await client
          .getRepository(Booking)
          .createQueryBuilder("booking")
          .leftJoinAndMapMany(
            "booking.rules",
            Property_Rule,
            "property_rule",
            "property_rule.property_id = booking.property_id"
          )
          .where("booking.property_id IN (:...propertyIds)", { propertyIds })
          .andWhere("booking.hostid = :hostId", { hostId: host_Id })
          .getMany()
      : [];

    const bookingsByProperty = new Map(propertyIds.map((propertyId) => [propertyId, []]));
    bookings.forEach((booking) => bookingsByProperty.get(booking.property_id)?.push(booking));

    const results = properties.map((property) => {
      const propertyBookings = bookingsByProperty.get(property.id) || [];
      const rules = buildPropertyRules(propertyBookings, property.rules || []);
      const normalizedBookings = propertyBookings.map(({ rules: bookingRules, ...booking }) => booking);

      return {
        ...property,
        rules,
        res: { response: normalizedBookings },
      };
    });
    return {
      response: results,
      statusCode: 200,
    };
  }

  // ---------
  // Read bookings by HostID (single property) - Used for the Calender as of now.
  // ---------
  async readByHostIdSingleProperty(host_id, property_Id) {
    const lambdaRepository = new LambdaRepository();
    const pricing = await lambdaRepository.getPropertyPricingById(property_Id);

    const client = await Database.getInstance();
    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.hostid = :hostid", { hostid: host_id })
      .andWhere("booking.property_id = :property_id", { property_id: property_Id })
      .getMany();

    if (query.length < 1) {
      throw new NotFoundException("No bookings found with given property_id and hostid.");
    }

    return {
      response: {
        query,
        pricing,
      },
      statusCode: 200,
    };
  }
  // ---------
  // Read bookings by departureDate + property_Id (auth-less) (this is for the guests)
  // ---------
  async readByDepartureDate(departureDate, property_Id) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")

      .select(["booking.arrivaldate", "booking.departuredate", "booking.cancellation_policy"])
      .where("booking.property_id = :property_id", { property_id: property_Id })
      .andWhere("booking.departuredate = :departuredate", { departuredate: departureDate })

      .getMany();

    if (!query) {
      throw new UnableToSearch();
    } else if (query.length < 1) {
      throw new NotFoundException("No booking found.");
    }
    return {
      response: query,
      statusCode: 200,
    };
  }

  async getBlockedDatesByPropertyId(propertyId) {
    const client = await Database.getInstance();
    const results = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .select(["booking.arrivaldate", "booking.departuredate"])
      .where("booking.property_id = :propertyId", { propertyId })
      .andWhere("booking.status NOT IN (:...excludedStatuses)", {
        excludedStatuses: NON_BLOCKING_BOOKING_STATUSES,
      })
      .getMany();

    return {
      statusCode: 200,
      response: results.map((b) => ({
        arrivaldate: b.arrivaldate,
        departuredate: b.departuredate,
      })),
    };
  }

  async getBookingById(id) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .select([
        "booking.id",
        "booking.arrivaldate",
        "booking.departuredate",
        "booking.createdat",
        "booking.guestid",
        "booking.guests",
        "booking.hostid",
        "booking.latepayment",
        "booking.paymentid",
        "booking.property_id",
        "booking.status",
        "booking.guestname",
        "booking.hostname",
        "booking.cancellation_policy",
        "booking.bookingtype",
        "booking.total_price",
        "booking.total_price_minor",
        "booking.currency",
        "booking.refund_requested_amount",
        "booking.refunded_amount",
        "booking.stripe_refund_id",
        "booking.refund_error",
        "booking.refund_status",
        "booking.booking_source",
        "booking.site_id",
        "booking.guest_email",
        "booking.public_booking_ref",
        "booking.checked_out_at",
        "booking.commissionable_accommodation_cents",
      ])
      .where("booking.id = :id", { id: id })
      .getOne();

    if (!query) {
      return {
        message: "No bookings found",
        statusCode: 204,
      };
    }
    return {
      response: query,
      statusCode: 200,
    };
  }

  async getBookingByPaymentId(paymentid) {
    const client = await Database.getInstance();
    const query = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.paymentid = :paymentid", { paymentid: paymentid })
      .getOne();

    if (!query) {
      throw new NotFoundException(
        `NotFoundException occurred: Tried to reference the database for the paymentid while no results were given back.`
      );
    }
    return query;
  }

  async createPublicSiteBookingRequest(values) {
    const client = await Database.getInstance();
    await client.createQueryBuilder().insert().into(Booking, Object.keys(values)).values(values).execute();
    return values;
  }

  async getByIdempotencyKey(idempotencyKey) {
    const client = await Database.getInstance();
    const booking = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .addSelect(["booking.guest_phone", "booking.house_rules_accepted_at"])
      .where("booking.idempotency_key = :idempotencyKey", { idempotencyKey })
      .getOne();
    return booking || null;
  }

  async getByPublicBookingRef(publicBookingRef) {
    const client = await Database.getInstance();
    const booking = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.public_booking_ref = :publicBookingRef", { publicBookingRef })
      .getOne();
    return booking || null;
  }

  async updateBookingStatus(id, status, channexChanges = []) {
    const values = status === CANCELLED_STATUS ? cancelledBookingValues() : { status: status };
    const query = await this.#saveWithOutbox(channexChanges, (manager) =>
      manager.createQueryBuilder().update(Booking).set(values).where("id = :id ", { id: id }).execute()
    );

    if (query.length < 1) {
      return {
        message: "An unexpected error occurred. The booking could not be updated. Please contact the devs.",
        statusCode: 204,
      };
    }
    return {
      response: query,
      statusCode: 200,
    };
  }

  // Pages by (createdat, id): a booking that is left (payment processing, or expiring failed) does not
  // block the ones after it, because the next page starts after the last booking of this one.
  async findOverdueAwaitingPaymentBookings(cutoffMs, { limit = 100, after = null } = {}) {
    const client = await Database.getInstance();
    const query = client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.status = :status", { status: AWAITING_PAYMENT_STATUS })
      .andWhere("booking.latepayment = false")
      .andWhere("(booking.booking_source IS NULL OR booking.booking_source <> :site)", { site: "STANDALONE_SITE" })
      .andWhere("COALESCE(booking.awaiting_payment_since, booking.createdat) <= :cutoffMs", { cutoffMs });
    if (after) {
      query.andWhere(
        "(booking.createdat > :afterCreatedAt OR (booking.createdat = :afterCreatedAt AND booking.id > :afterId))",
        { afterCreatedAt: after.createdat, afterId: after.id }
      );
    }
    return query.orderBy("booking.createdat", "ASC").addOrderBy("booking.id", "ASC").limit(limit).getMany();
  }

  async expireAwaitingPaymentBooking(id, paymentId, channexChanges = []) {
    const client = await Database.getInstance();
    return withDsqlRetry(() =>
      client.transaction(async (manager) => {
        const result = await manager
          .createQueryBuilder()
          .update(Booking)
          .set({ status: EXPIRED_STATUS })
          .where("id = :id", { id })
          .andWhere("status = :status", { status: AWAITING_PAYMENT_STATUS })
          .andWhere("paymentid = :paymentId", { paymentId })
          .execute();
        if (Number(result?.affected || 0) !== 1) return false;
        for (const change of channexChanges.filter(Boolean)) {
          await this.ariChangeFanout.enqueueAriChange(manager, change);
        }
        return true;
      })
    );
  }
  async declineInquiryIfOpen(id) {
    const client = await Database.getInstance();
    const result = await client
      .getRepository(Booking)
      .createQueryBuilder()
      .update(Booking)
      .set({ status: "Declined" })
      .where("id = :id", { id })
      .andWhere("status = :inquiry", { inquiry: "Inquiry" })
      .execute();

    return Number(result?.affected || 0) === 1;
  }

  async markBookingCheckedOut(id) {
    const client = await Database.getInstance();
    const result = await client
      .getRepository(Booking)
      .createQueryBuilder()
      .update(Booking)
      .set({ checked_out_at: Date.now() })
      .where("id = :id", { id })
      .andWhere("checked_out_at IS NULL")
      .execute();

    return Number(result?.affected || 0) === 1;
  }

  async markBookingPaidWithOutbox(id) {
    const client = await Database.getInstance();
    return client.transaction(async (manager) => {
      const transitionedAt = Date.now();
      const updateResult = await manager
        .createQueryBuilder()
        .update(Booking)
        .set({ status: "Paid" })
        .where("id = :id", { id })
        .andWhere("status NOT IN (:...lockedStatuses)", { lockedStatuses: ["Paid", EXPIRED_STATUS] })
        .execute();

      if (Number(updateResult?.affected || 0) !== 1) return false;

      await manager
        .createQueryBuilder()
        .insert()
        .into(BookingAutomationOutbox)
        .values({
          id: randomUUID(),
          bookingId: id,
          eventType: "BOOKING_PAID",
          eventVersion: 1,
          occurredAt: transitionedAt,
          status: "PENDING",
          attemptCount: 0,
          failureReason: null,
          createdAt: transitionedAt,
          updatedAt: transitionedAt,
          processedAt: null,
        })
        .orIgnore()
        .execute();

      return true;
    });
  }

  async listOpenSiteCheckouts(limit) {
    const client = await Database.getInstance();
    return client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .select([
        "booking.id",
        "booking.property_id",
        "booking.hostid",
        "booking.arrivaldate",
        "booking.departuredate",
        "booking.paymentid",
        "booking.total_price_minor",
        "booking.guest_email",
        "booking.guestname",
        "booking.public_booking_ref",
      ])
      .where("booking.status = :status", { status: "Awaiting Payment" })
      .andWhere("booking.booking_source = :source", { source: "STANDALONE_SITE" })
      .andWhere("booking.paymentid LIKE :sessionPrefix", { sessionPrefix: "cs\\_%" })
      .orderBy("booking.createdat", "ASC")
      .take(limit)
      .getMany();
  }

  async markSiteCheckoutPaid({ bookingId, sessionId, paymentIntentId }) {
    const client = await Database.getInstance();
    return withDsqlRetry(() =>
      client.transaction(async (manager) => {
        const result = await manager
          .createQueryBuilder()
          .update(Booking)
          .set({ status: "Paid", paymentid: paymentIntentId })
          .where("id = :id", { id: bookingId })
          .andWhere("status = :awaiting", { awaiting: "Awaiting Payment" })
          .andWhere("paymentid = :sessionId", { sessionId })
          .execute();
        if (Number(result?.affected || 0) !== 1) return false;

        const transitionedAt = Date.now();
        await manager
          .createQueryBuilder()
          .insert()
          .into(BookingAutomationOutbox)
          .values({
            id: randomUUID(),
            bookingId,
            eventType: "BOOKING_PAID",
            eventVersion: 1,
            occurredAt: transitionedAt,
            status: "PENDING",
            attemptCount: 0,
            failureReason: null,
            createdAt: transitionedAt,
            updatedAt: transitionedAt,
            processedAt: null,
          })
          .orIgnore()
          .execute();
        return true;
      })
    );
  }

  async failSiteCheckout({ bookingId, sessionId, channexChange }) {
    const client = await Database.getInstance();
    return withDsqlRetry(() =>
      client.transaction(async (manager) => {
        const result = await manager
          .createQueryBuilder()
          .update(Booking)
          .set({ status: "Failed" })
          .where("id = :id", { id: bookingId })
          .andWhere("status = :awaiting", { awaiting: "Awaiting Payment" })
          .andWhere("paymentid = :sessionId", { sessionId })
          .execute();
        if (Number(result?.affected || 0) !== 1) return false;
        if (channexChange) await this.ariChangeFanout.enqueueAriChange(manager, channexChange);
        return true;
      })
    );
  }

  async cancelSiteBookingByHost({ booking, channexChange, refundOwedCents = null }) {
    const client = await Database.getInstance();
    const owedRefund =
      refundOwedCents === null
        ? {}
        : { refund_requested_amount: refundOwedCents, refund_status: REFUND_UNKNOWN_STATUS };
    return withDsqlRetry(() =>
      client.transaction(async (manager) => {
        const result = await manager
          .createQueryBuilder()
          .update(Booking)
          .set({ ...cancelledBookingValues(), ...owedRefund })
          .where("id = :id", { id: booking.id })
          .andWhere("hostid = :hostId", { hostId: booking.hostid })
          .andWhere("booking_source = :source", { source: STANDALONE_SITE_SOURCE })
          .andWhere("status = :status", { status: booking.status })
          .andWhere("paymentid = :paymentId", { paymentId: booking.paymentid })
          .execute();
        if (Number(result?.affected || 0) !== 1) return false;
        if (channexChange) await this.ariChangeFanout.enqueueAriChange(manager, channexChange);
        return true;
      })
    );
  }

  async flagLateSitePayment({ bookingId, sessionId, paymentIntentId }) {
    const client = await Database.getInstance();
    const result = await client
      .createQueryBuilder()
      .update(Booking)
      .set({
        refund_status: REFUND_UNKNOWN_STATUS,
        refund_error: `Payment ${paymentIntentId} came in after this booking stopped waiting for it; refund it in Stripe.`,
      })
      .where("id = :id", { id: bookingId })
      .andWhere("paymentid = :sessionId", { sessionId })
      .andWhere("status <> :awaiting", { awaiting: AWAITING_PAYMENT_STATUS })
      .andWhere("refund_error IS NULL")
      .execute();
    return Number(result?.affected || 0) === 1;
  }

  // Aurora DSQL uses optimistic concurrency: nothing blocks. FOR UPDATE puts the target and its
  // overlapping Inquiry siblings in this transaction's conflict set, so when two overlapping
  // inquiries are accepted at once, the second commit fails with SQLSTATE 40001 (OC000) and rolls
  // back entirely. Retrying re-reads the committed state, where the loser finds its target already
  // declined and returns accepted:false instead of surfacing a raw conflict error.
  async acceptInquiryWithOverlapDecline(args) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await this.acceptInquiryWithOverlapDeclineOnce(args);
      } catch (error) {
        const isConflict = error?.code === SERIALIZATION_FAILURE_SQLSTATE;
        if (!isConflict || attempt >= ACCEPT_INQUIRY_MAX_ATTEMPTS) throw error;
      }
    }
  }

  async acceptInquiryWithOverlapDeclineOnce({
    bookingId,
    propertyId,
    arrivalDateMs,
    departureDateMs,
    acceptedValues = {},
    refuseChangedStay = false,
  }) {
    const client = await Database.getInstance();
    return client.transaction(async (manager) => {
      const lockedRows = await manager
        .getRepository(Booking)
        .createQueryBuilder("booking")
        .setLock("pessimistic_write")
        .where("booking.property_id = :propertyId", { propertyId })
        .andWhere("booking.status NOT IN (:...excludedStatuses)", { excludedStatuses: ACCEPT_INQUIRY_EXCLUDED_STATUSES })
        .andWhere("booking.arrivaldate < :departureDateMs", { departureDateMs })
        .andWhere("booking.departuredate > :arrivalDateMs", { arrivalDateMs })
        .getMany();

      const targetRow = lockedRows.find((row) => row.id === bookingId);
      if (!targetRow || targetRow.status !== "Inquiry") {
        return { accepted: false, declinedCount: 0 };
      }
      const stayChanged =
        Number(targetRow.arrivaldate) !== Number(arrivalDateMs) ||
        Number(targetRow.departuredate) !== Number(departureDateMs);
      if (refuseChangedStay && stayChanged) {
        return { accepted: false, declinedCount: 0, reason: STAY_CHANGED };
      }

      // A concurrent create() or accept() may have already moved an overlapping booking past
      // Inquiry before this transaction acquired the lock. Confirming here would double-book,
      // so refuse instead of only declining Inquiry siblings.
      const hasBlockingOverlap = lockedRows.some((row) => row.id !== bookingId && row.status !== "Inquiry");
      if (hasBlockingOverlap) {
        return { accepted: false, declinedCount: 0, reason: CONFLICT_EXISTING_BOOKING };
      }

      await manager
        .createQueryBuilder()
        .update(Booking)
        .set({ ...acceptedValues, status: AWAITING_PAYMENT_STATUS, awaiting_payment_since: Date.now() })
        .where("id = :id", { id: bookingId })
        .execute();

      // The accepted booking now blocks its nights, so Channex and SiteMinder have to close them too. The
      // locked row has the current dates; the ones passed in were read before the lock.
      const channexChange = bookingAvailabilityChange(propertyId, ARI_CHANGE_SOURCE.BOOKING, {
        arrivalMs: Number(targetRow.arrivaldate),
        departureMs: Number(targetRow.departuredate),
      });
      if (channexChange) await this.ariChangeFanout.enqueueAriChange(manager, channexChange);

      const overlapping = lockedRows.filter((row) => row.id !== bookingId);
      for (const overlap of overlapping) {
        await manager.createQueryBuilder().update(Booking).set({ status: "Declined" }).where("id = :id", { id: overlap.id }).execute();
      }

      return { accepted: true, declinedCount: overlapping.length };
    });
  }

  async updateBookingDates(id, arrivalDateMs, departureDateMs, channexChanges = [], { notifyAutomations = false } = {}) {
    const query = await this.#saveWithOutbox(
      channexChanges,
      (manager) =>
        manager
          .createQueryBuilder()
          .update(Booking)
          .set({
            arrivaldate: Number.parseFloat(arrivalDateMs),
            departuredate: Number.parseFloat(departureDateMs),
          })
          .where("id = :id", { id })
          .execute(),
      notifyAutomations ? (manager) => this.#enqueueBookingDatesChanged(manager, id) : null
    );

    return {
      response: query,
      statusCode: 200,
    };
  }

  async updateBookingSpecialRequest(id, specialRequest) {
    const client = await Database.getInstance();
    const query = await client
      .createQueryBuilder()
      .update(Booking)
      .set({
        special_request: specialRequest,
      })
      .where("id = :id", { id })
      .execute();

    return {
      response: query,
      statusCode: 200,
    };
  }

  async cancelBookingByGuest(id, guestId, channexChanges = []) {
    const client = await Database.getInstance();

    const existing = await client
      .getRepository(Booking)
      .createQueryBuilder("booking")
      .where("booking.id = :id", { id })
      .getOne();

    if (!existing) {
      throw new NotFoundException("Booking not found.");
    }

    if (existing.guestid !== guestId) {
      throw new Forbidden("Only the guest of this booking may cancel this booking.");
    }

    if (ALREADY_CANCELLED_STATUSES.has(existing.status)) {
      return { response: existing, statusCode: 200 };
    }

    await this.#saveWithOutbox(channexChanges, (manager) =>
      manager.createQueryBuilder().update(Booking).set(cancelledBookingValues()).where("id = :id", { id }).execute()
    );

    return { response: await this.#readBooking(client, id), statusCode: 200 };
  }

  // Runs after the cancellation has committed and the refund was attempted, so a failing
  // cancellation never leaves money refunded on a booking that is still active.
  async recordGuestRefund(id, refundInfo = {}) {
    const client = await Database.getInstance();
    const updateData = {};
    if (refundInfo.requestedAmount !== undefined) {
      updateData.refund_requested_amount = refundInfo.requestedAmount;
    }
    if (refundInfo.refundedAmount !== undefined) {
      updateData.refunded_amount = refundInfo.refundedAmount;
    }
    if (refundInfo.stripeRefundId) {
      updateData.stripe_refund_id = refundInfo.stripeRefundId;
    }
    if (refundInfo.refundError !== undefined) {
      updateData.refund_error = refundInfo.refundError;
    }
    if (refundInfo.refundStatus !== undefined) {
      updateData.refund_status = refundInfo.refundStatus;
    }
    if (Object.keys(updateData).length) {
      await client
        .createQueryBuilder()
        .update(Booking)
        .set(updateData)
        .where("id = :id", { id })
        .andWhere("(refund_status IS NULL OR refund_status <> :refunded)", { refunded: REFUNDED_STATUS })
        .execute();
    }

    return { response: await this.#readBooking(client, id), statusCode: 200 };
  }

  async #readBooking(client, id) {
    return client.getRepository(Booking).createQueryBuilder("booking").where("booking.id = :id", { id }).getOne();
  }
}

export default ReservationRepository;
