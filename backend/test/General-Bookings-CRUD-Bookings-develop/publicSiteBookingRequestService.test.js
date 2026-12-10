import { inspect } from "node:util";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import PublicSiteBookingRequestService from "../../functions/General-Bookings-CRUD-Bookings-develop/business/publicSiteBookingRequestService.js";
import { PublicBookingRequestError } from "../../functions/General-Bookings-CRUD-Bookings-develop/util/exception/PublicBookingRequestError.js";
import ConflictException from "../../functions/General-Bookings-CRUD-Bookings-develop/util/exception/ConflictException.js";
import { parseBookingDateToMs } from "../../functions/General-Bookings-CRUD-Bookings-develop/util/bookingDateParser.js";
import { signWebsiteQuoteToken } from "../../functions/.shared/websiteQuoteToken.js";
import {
  fingerprintGuestHouseRules,
  listGuestHouseRules,
} from "../../functions/PropertyHandler/business/service/websiteGuestHouseRules.js";

const SECRET = "quote-secret";
const NOW = Date.parse("2026-09-07T10:00:00.000Z");
const THIRTY_MINUTES_MS = 30 * 60 * 1000;
const SITE = { id: "site-1", propertyId: "property-1", hostId: "host-1", status: "PUBLISHED" };
const PRICE_BREAKDOWN = {
  currency: "EUR",
  nightlyBaseTotal: 76000,
  cleaningFee: 5000,
  discounts: [],
  taxes: [],
  fees: [],
  total: 81000,
};
const TOKEN_PAYLOAD = {
  v: 1,
  quoteId: "quote_1",
  siteId: "site-1",
  propertyId: "property-1",
  checkIn: "2026-10-01",
  checkOut: "2026-10-05",
  guests: 2,
  priceBreakdown: PRICE_BREAKDOWN,
  expiresAt: new Date(NOW + THIRTY_MINUTES_MS).toISOString(),
};
const QUOTE_TOKEN = signWebsiteQuoteToken(TOKEN_PAYLOAD, SECRET);
const FRESH_QUOTE = {
  ...TOKEN_PAYLOAD,
  quoteId: "quote_2",
  quoteToken: signWebsiteQuoteToken({ ...TOKEN_PAYLOAD, quoteId: "quote_2" }, SECRET),
};
const ARRIVAL_MS = parseBookingDateToMs("2026-10-01", "checkIn");
const DEPARTURE_MS = parseBookingDateToMs("2026-10-05", "checkOut");
const EXISTING_ROW = {
  id: "booking-existing",
  site_id: "site-1",
  property_id: "property-1",
  arrivaldate: ARRIVAL_MS,
  departuredate: DEPARTURE_MS,
  guests: 2,
  total_price: 810,
  total_price_minor: "81000",
  public_booking_ref: "DBW-EXISTINGAA",
  status: "Inquiry",
  idempotency_key: "idem-1",
  guestname: "Guest Name",
  guest_email: "guest@example.com",
};

const REQUEST = {
  siteId: "site-1",
  idempotencyKey: "idem-1",
  quoteToken: QUOTE_TOKEN,
  guest: { name: "Guest Name", email: "guest@example.com" },
  session: { sessionId: "visitor-1" },
  requestId: "req-1",
};

const uniqueViolation = (constraint) => Object.assign(new Error("duplicate key"), { code: "23505", constraint });
const serializationFailure = () => Object.assign(new Error("transaction conflict (OC000)"), { code: "40001" });

const EMAIL_DETAILS = {
  siteName: "Kahani Paradise",
  city: "Modica",
  country: "Italy",
  checkInFrom: "15:00:00",
  checkOutFrom: "10:00:00",
  photoUrl: "https://accommodation.s3.eu-north-1.amazonaws.com/p1/web.jpg",
  propertyUrl: "https://kahani.example",
};

const buildDeps = (overrides = {}) => ({
  guestEmailDetailsRepository: { getDetails: jest.fn().mockResolvedValue(EMAIL_DETAILS) },
  standaloneSiteRepository: { getSiteById: jest.fn().mockResolvedValue(SITE) },
  reservationRepository: {
    getByIdempotencyKey: jest.fn().mockResolvedValue(null),
    createPublicSiteBookingRequest: jest.fn().mockImplementation(async (values) => values),
    assertNoBookingConflict: jest.fn().mockResolvedValue(true),
  },
  propertyRepository: {
    assertBookingDatesAvailable: jest.fn().mockResolvedValue(true),
    getCancellationPolicyByPropertyId: jest.fn().mockResolvedValue("flexible"),
    getPropertyById: jest.fn().mockResolvedValue({ id: "property-1", title: "Sea View Loft" }),
  },
  externalCalendarService: { ensureNoExternalConflict: jest.fn().mockResolvedValue(undefined) },
  quoteRevalidationClient: { requoteSite: jest.fn().mockResolvedValue({ ok: true, quote: FRESH_QUOTE }) },
  standaloneSiteEventRepository: { recordEvent: jest.fn().mockResolvedValue(undefined) },
  systemManagerRepository: { getSystemManagerParameter: jest.fn().mockResolvedValue(SECRET) },
  getHostContactById: jest.fn().mockResolvedValue({ email: "host@example.com", name: "Host Name" }),
  sendBookingRequestEmails: jest.fn().mockResolvedValue(undefined),
  generatePublicBookingRef: jest.fn().mockReturnValue("DBW-ABCDEFGHJK"),
  clock: () => NOW,
  ...overrides,
});

const buildService = (overrides = {}) => {
  const deps = buildDeps(overrides);
  return { service: new PublicSiteBookingRequestService(deps), deps };
};

const expectError = async (promise, code) => {
  await expect(promise).rejects.toBeInstanceOf(PublicBookingRequestError);
  await expect(promise).rejects.toMatchObject({ code });
};

describe("PublicSiteBookingRequestService.createBookingRequest", () => {
  it.each([null, "", "  ", undefined])(
    "keeps the commissionable amount empty when the quote's nightly total is %p",
    async (nightlyBaseTotal) => {
      const quote = { ...FRESH_QUOTE, priceBreakdown: { ...PRICE_BREAKDOWN, nightlyBaseTotal } };
      const { service, deps } = buildService({
        quoteRevalidationClient: { requoteSite: jest.fn().mockResolvedValue({ ok: true, quote }) },
      });

      await service.createBookingRequest(REQUEST);

      expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
        expect.objectContaining({ commissionable_accommodation_cents: null })
      );
    }
  );

  it("creates an Inquiry booking attributed to the direct booking website and returns the public reference", async () => {
    const { service, deps } = buildService();

    const result = await service.createBookingRequest(REQUEST);

    expect(result).toEqual({
      statusCode: 201,
      response: {
        publicBookingRef: "DBW-ABCDEFGHJK",
        status: "REQUESTED",
        siteId: "site-1",
        checkIn: "2026-10-01",
        checkOut: "2026-10-05",
        guests: 2,
        total: 81000,
        currency: "EUR",
      },
    });
    expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "Inquiry",
        booking_source: "STANDALONE_SITE",
        bookingtype: "inquiry",
        site_id: "site-1",
        property_id: "property-1",
        hostid: "host-1",
        hostname: "Host Name",
        guestname: "Guest Name",
        guest_email: "guest@example.com",
        guests: 2,
        arrivaldate: ARRIVAL_MS,
        departuredate: DEPARTURE_MS,
        total_price: 810,
        total_price_minor: "81000",
        commissionable_accommodation_cents: "76000",
        cancellation_policy: "flexible",
        paymentid: "FAILED: ",
        latepayment: false,
        idempotency_key: "idem-1",
        public_booking_ref: "DBW-ABCDEFGHJK",
        guestid: expect.stringMatching(/^dbw-[0-9a-f-]{36}$/),
      })
    );
  });

  it("re-quotes through PropertyHandler with the token's stay, never the client's", async () => {
    const { service, deps } = buildService();

    await service.createBookingRequest(REQUEST);

    expect(deps.quoteRevalidationClient.requoteSite).toHaveBeenCalledWith({
      siteId: "site-1",
      checkIn: "2026-10-01",
      checkOut: "2026-10-05",
      guests: 2,
      sessionId: "visitor-1",
      requestId: "req-1",
    });
  });

  it("runs the write-time guards with the token's dates before inserting", async () => {
    const { service, deps } = buildService();

    await service.createBookingRequest(REQUEST);

    expect(deps.propertyRepository.assertBookingDatesAvailable).toHaveBeenCalledWith({
      propertyId: "property-1",
      arrivalDateMs: ARRIVAL_MS,
      departureDateMs: DEPARTURE_MS,
    });
    expect(deps.reservationRepository.assertNoBookingConflict).toHaveBeenCalledWith({
      propertyId: "property-1",
      arrivalDateMs: ARRIVAL_MS,
      departureDateMs: DEPARTURE_MS,
    });
    expect(deps.externalCalendarService.ensureNoExternalConflict).toHaveBeenCalledWith({
      propertyId: "property-1",
      arrivalMs: ARRIVAL_MS,
      departureMs: DEPARTURE_MS,
    });
  });

  it("records a SITE_BOOKING_REQUESTED event and sends both emails after the insert", async () => {
    const { service, deps } = buildService();

    await service.createBookingRequest(REQUEST);

    expect(deps.standaloneSiteEventRepository.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        propertyId: "property-1",
        hostId: "host-1",
        eventType: "SITE_BOOKING_REQUESTED",
        payload: expect.objectContaining({
          requestId: "req-1",
          siteId: "site-1",
          quoteId: "quote_1",
          publicBookingRef: "DBW-ABCDEFGHJK",
          sessionId: "visitor-1",
        }),
      })
    );
    expect(deps.sendBookingRequestEmails).toHaveBeenCalledWith(
      expect.objectContaining({
        hostEmail: "host@example.com",
        guestEmail: "guest@example.com",
        bookingInfo: expect.objectContaining({
          publicBookingRef: "DBW-ABCDEFGHJK",
          propertyName: "Sea View Loft",
          guestName: "Guest Name",
          guestEmail: "guest@example.com",
          guests: 2,
          checkIn: "2026-10-01",
          checkOut: "2026-10-05",
          ...EMAIL_DETAILS,
          priceBreakdown: PRICE_BREAKDOWN,
          total: 81000,
        }),
      })
    );
    expect(deps.guestEmailDetailsRepository.getDetails).toHaveBeenCalledWith({
      siteId: "site-1",
      propertyId: "property-1",
    });
    const insertOrder = deps.reservationRepository.createPublicSiteBookingRequest.mock.invocationCallOrder[0];
    expect(deps.sendBookingRequestEmails.mock.invocationCallOrder[0]).toBeGreaterThan(insertOrder);
    expect(deps.standaloneSiteEventRepository.recordEvent.mock.invocationCallOrder[0]).toBeGreaterThan(insertOrder);
  });

  it("still returns 201 when emails or event recording fail", async () => {
    const { service } = buildService({
      sendBookingRequestEmails: jest.fn().mockRejectedValue(new Error("mail down")),
      standaloneSiteEventRepository: { recordEvent: jest.fn().mockRejectedValue(new Error("event store down")) },
    });

    await expect(service.createBookingRequest(REQUEST)).resolves.toMatchObject({ statusCode: 201 });
  });

  it("still sends the request emails without the site details when they cannot be read", async () => {
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const { service, deps } = buildService({
      guestEmailDetailsRepository: { getDetails: jest.fn().mockRejectedValue(new Error("db down")) },
    });

    await expect(service.createBookingRequest(REQUEST)).resolves.toMatchObject({ statusCode: 201 });

    const [{ bookingInfo }] = deps.sendBookingRequestEmails.mock.calls[0];
    expect(bookingInfo).toMatchObject({ publicBookingRef: "DBW-ABCDEFGHJK", propertyName: "Sea View Loft", total: 81000 });
    expect(bookingInfo).not.toHaveProperty("siteName");
    expect(log).toHaveBeenCalledWith(
      "The details for the booking request email could not be read.",
      expect.objectContaining({ siteId: "site-1", message: "db down" })
    );
    log.mockRestore();
  });

  it("falls back to the WIP-Host sentinel and skips the host email when the host lookup fails", async () => {
    const { service, deps } = buildService({ getHostContactById: jest.fn().mockRejectedValue(new Error("no user")) });

    await expect(service.createBookingRequest(REQUEST)).resolves.toMatchObject({ statusCode: 201 });

    expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
      expect.objectContaining({ hostname: "WIP-Host" })
    );
    expect(deps.sendBookingRequestEmails).toHaveBeenCalledWith(expect.objectContaining({ hostEmail: null }));
  });

  describe("idempotency", () => {
    it("replays the original response for a known key and the same guest without re-quoting or inserting", async () => {
      const { service, deps } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue(EXISTING_ROW),
          createPublicSiteBookingRequest: jest.fn(),
          assertNoBookingConflict: jest.fn(),
        },
      });

      const result = await service.createBookingRequest({
        ...REQUEST,
        guest: { name: " Guest Name ", email: " Guest@Example.com " },
      });

      expect(result).toEqual({
        statusCode: 201,
        response: {
          publicBookingRef: "DBW-EXISTINGAA",
          status: "REQUESTED",
          siteId: "site-1",
          checkIn: "2026-10-01",
          checkOut: "2026-10-05",
          guests: 2,
          total: 81000,
          currency: "EUR",
        },
      });
      expect(deps.quoteRevalidationClient.requoteSite).not.toHaveBeenCalled();
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    it("rejects a key reused for a different stay as idempotency_key_reused", async () => {
      const { service } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue({ ...EXISTING_ROW, guests: 3 }),
          createPublicSiteBookingRequest: jest.fn(),
          assertNoBookingConflict: jest.fn(),
        },
      });

      await expectError(service.createBookingRequest(REQUEST), "idempotency_key_reused");
    });

    it("rejects a key used for another property of the site as idempotency_key_reused", async () => {
      const { service, deps } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue({ ...EXISTING_ROW, property_id: "property-2" }),
          createPublicSiteBookingRequest: jest.fn(),
          assertNoBookingConflict: jest.fn(),
        },
      });

      await expectError(service.createBookingRequest(REQUEST), "idempotency_key_reused");
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    it.each([
      ["the email was fixed", { name: "Guest Name", email: "fixed@example.com" }],
      ["the name was fixed", { name: "Guest Namee", email: "guest@example.com" }],
    ])("answers idempotency_key_reused when %s after an unknown outcome", async (_, guest) => {
      const { service, deps } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue(EXISTING_ROW),
          createPublicSiteBookingRequest: jest.fn(),
          assertNoBookingConflict: jest.fn(),
        },
      });

      await expectError(service.createBookingRequest({ ...REQUEST, guest }), "idempotency_key_reused");
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    describe.each([
      ["a unique violation on the key", () => uniqueViolation("booking_idempotency_key_unique")],
      ["a serialization failure", serializationFailure],
    ])("when a concurrent request on the same key makes the insert fail with %s", (_, raceError) => {
      const losingTheRaceTo = (winner) => ({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(winner),
          createPublicSiteBookingRequest: jest.fn().mockRejectedValue(raceError()),
          assertNoBookingConflict: jest.fn().mockResolvedValue(true),
        },
      });

      it("replays the winner's request for the same details", async () => {
        const { service, deps } = buildService(losingTheRaceTo(EXISTING_ROW));

        const result = await service.createBookingRequest(REQUEST);

        expect(result.response.publicBookingRef).toBe("DBW-EXISTINGAA");
        expect(deps.reservationRepository.getByIdempotencyKey).toHaveBeenCalledTimes(2);
        expect(deps.reservationRepository.getByIdempotencyKey).toHaveBeenNthCalledWith(2, REQUEST.idempotencyKey);
      });

      it("answers 422 idempotency_key_reused when the winner has another email", async () => {
        const { service } = buildService(losingTheRaceTo({ ...EXISTING_ROW, guest_email: "other@example.com" }));

        await expect(service.createBookingRequest(REQUEST)).rejects.toMatchObject({
          code: "idempotency_key_reused",
          statusCode: 422,
        });
      });

      it("answers 503 booking_service_unavailable when no request has the key", async () => {
        const { service } = buildService(losingTheRaceTo(null));

        await expect(service.createBookingRequest(REQUEST)).rejects.toMatchObject({
          code: "booking_service_unavailable",
          statusCode: 503,
        });
      });
    });

    describe("with a phone and a message", () => {
      const PHONE = "+31 6 1234 5678";
      const MESSAGE = "We arrive\nafter 22:00.";
      const STORED_ROW = { ...EXISTING_ROW, guest_phone: PHONE, special_request: MESSAGE };
      const retry = (guest, message) => ({ ...REQUEST, guest: { ...REQUEST.guest, ...guest }, message });
      const findingRow = (row) => ({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue(row),
          createPublicSiteBookingRequest: jest.fn(),
          assertNoBookingConflict: jest.fn(),
        },
      });

      it("replays the stored request for the same phone and message written with other spaces and line breaks", async () => {
        const { service, deps } = buildService(findingRow(STORED_ROW));

        const result = await service.createBookingRequest(
          retry({ phone: ` ${PHONE} ` }, "We arrive\r\nafter 22:00.  ")
        );

        expect(result.response.publicBookingRef).toBe("DBW-EXISTINGAA");
        expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
      });

      it.each([
        ["the phone was changed", STORED_ROW, { phone: "+31 6 8765 4321" }, MESSAGE],
        ["the phone was removed", STORED_ROW, { phone: "" }, MESSAGE],
        ["the message was changed", STORED_ROW, { phone: PHONE }, "We arrive before noon."],
        ["the message was removed", STORED_ROW, { phone: PHONE }, ""],
        ["a phone was added to a request stored without one", EXISTING_ROW, { phone: PHONE }, undefined],
      ])("answers idempotency_key_reused when %s after an unknown outcome", async (_, row, guest, message) => {
        const { service, deps } = buildService(findingRow(row));

        await expectError(service.createBookingRequest(retry(guest, message)), "idempotency_key_reused");
        expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
      });

      it("answers idempotency_key_reused when a concurrent request with another phone wins the insert race", async () => {
        const { service } = buildService({
          reservationRepository: {
            getByIdempotencyKey: jest
              .fn()
              .mockResolvedValueOnce(null)
              .mockResolvedValueOnce({ ...STORED_ROW, guest_phone: "+31 6 8765 4321" }),
            createPublicSiteBookingRequest: jest
              .fn()
              .mockRejectedValue(uniqueViolation("booking_idempotency_key_unique")),
            assertNoBookingConflict: jest.fn().mockResolvedValue(true),
          },
        });

        await expectError(service.createBookingRequest(retry({ phone: PHONE }, MESSAGE)), "idempotency_key_reused");
      });
    });

    it("regenerates the public reference once when it collides", async () => {
      const { service, deps } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue(null),
          createPublicSiteBookingRequest: jest
            .fn()
            .mockRejectedValueOnce(uniqueViolation("booking_public_booking_ref_unique"))
            .mockImplementation(async (values) => values),
          assertNoBookingConflict: jest.fn().mockResolvedValue(true),
        },
        generatePublicBookingRef: jest.fn().mockReturnValueOnce("DBW-AAAAAAAAAA").mockReturnValueOnce("DBW-BBBBBBBBBB"),
      });

      const result = await service.createBookingRequest(REQUEST);

      expect(result.response.publicBookingRef).toBe("DBW-BBBBBBBBBB");
      expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["missing", undefined, "missing_idempotency_key"],
      ["blank", "   ", "missing_idempotency_key"],
      ["too long", "k".repeat(256), "invalid_idempotency_key"],
    ])("rejects a %s idempotency key before touching any repository", async (_label, idempotencyKey, code) => {
      const { service, deps } = buildService();

      await expectError(service.createBookingRequest({ ...REQUEST, idempotencyKey }), code);
      expect(deps.standaloneSiteRepository.getSiteById).not.toHaveBeenCalled();
      expect(deps.reservationRepository.getByIdempotencyKey).not.toHaveBeenCalled();
    });
  });

  describe("token and site checks", () => {
    it("rejects a token signed with another secret as quote_expired", async () => {
      const { service } = buildService({
        systemManagerRepository: { getSystemManagerParameter: jest.fn().mockResolvedValue("other-secret") },
      });
      await expectError(service.createBookingRequest(REQUEST), "quote_expired");
    });

    it("rejects an expired token as quote_expired", async () => {
      const { service } = buildService({ clock: () => NOW + THIRTY_MINUTES_MS + 1 });
      await expectError(service.createBookingRequest(REQUEST), "quote_expired");
    });

    it("rejects a token issued for another site as quote_token_invalid", async () => {
      const { service } = buildService();
      await expectError(service.createBookingRequest({ ...REQUEST, siteId: "site-2" }), "quote_token_invalid");
    });

    it("re-quotes a token for another property of the site with that property, and refuses it when the quote does", async () => {
      const { service, deps } = buildService({
        standaloneSiteRepository: { getSiteById: jest.fn().mockResolvedValue({ ...SITE, propertyId: "property-9" }) },
        quoteRevalidationClient: {
          requoteSite: jest.fn().mockResolvedValue({ ok: false, status: 404, code: "property_not_found", message: "" }),
        },
      });

      const promise = service.createBookingRequest(REQUEST);

      await expect(promise).rejects.toMatchObject({
        code: "property_not_found",
        statusCode: 404,
        message: "This property can no longer be booked on this website.",
      });
      expect(deps.quoteRevalidationClient.requoteSite).toHaveBeenCalledWith(
        expect.objectContaining({ siteId: "site-1", propertyId: "property-1" })
      );
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    it.each([
      ["no property", { propertyId: undefined }],
      ["an empty property", { propertyId: "  " }],
    ])("rejects a token with %s as quote_token_invalid before reading the site", async (_label, change) => {
      const { service, deps } = buildService();
      const quoteToken = signWebsiteQuoteToken({ ...TOKEN_PAYLOAD, ...change }, SECRET);

      await expectError(service.createBookingRequest({ ...REQUEST, quoteToken }), "quote_token_invalid");
      expect(deps.standaloneSiteRepository.getSiteById).not.toHaveBeenCalled();
    });

    it.each([
      ["missing", null, "site_not_found"],
      ["suspended", { ...SITE, status: "SUSPENDED" }, "site_suspended"],
      ["unpublished", { ...SITE, status: "PREVIEW" }, "site_not_published"],
    ])("rejects a %s site", async (_label, site, code) => {
      const { service, deps } = buildService({
        standaloneSiteRepository: { getSiteById: jest.fn().mockResolvedValue(site) },
      });
      await expectError(service.createBookingRequest(REQUEST), code);
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });
  });

  describe("revalidation", () => {
    it("passes a quote endpoint rejection through with its code", async () => {
      const { service } = buildService({
        quoteRevalidationClient: {
          requoteSite: jest.fn().mockResolvedValue({ ok: false, status: 409, code: "unavailable_dates", message: "Taken." }),
        },
      });
      const promise = service.createBookingRequest(REQUEST);
      await expectError(promise, "unavailable_dates");
      await expect(promise).rejects.toMatchObject({ message: "Taken." });
    });

    it("rejects a changed price as quote_expired", async () => {
      const { service, deps } = buildService({
        quoteRevalidationClient: {
          requoteSite: jest.fn().mockResolvedValue({
            ok: true,
            quote: { ...FRESH_QUOTE, priceBreakdown: { ...PRICE_BREAKDOWN, total: 90000 } },
          }),
        },
      });
      await expectError(service.createBookingRequest(REQUEST), "quote_expired");
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    it("maps a write-time guard conflict to unavailable_dates", async () => {
      const { service } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue(null),
          createPublicSiteBookingRequest: jest.fn(),
          assertNoBookingConflict: jest.fn().mockRejectedValue(new ConflictException("Selected dates are not available.")),
        },
      });
      await expectError(service.createBookingRequest(REQUEST), "unavailable_dates");
    });

    it("maps a repository failure to booking_service_unavailable", async () => {
      const { service } = buildService({
        standaloneSiteRepository: { getSiteById: jest.fn().mockRejectedValue(new Error("connection reset")) },
      });
      await expectError(service.createBookingRequest(REQUEST), "booking_service_unavailable");
    });
  });

  describe("phone and message", () => {
    const PHONE = "+31 (0)6 12.34-56 78";
    const withNote = (guest, message) => ({ ...REQUEST, guest: { ...REQUEST.guest, ...guest }, message });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("stores the phone and message with the request and mails them to the host, but keeps them out of the event and the logs", async () => {
      const consoleCalls = [jest.spyOn(console, "error"), jest.spyOn(console, "log")].map((spy) =>
        spy.mockImplementation(() => undefined)
      );
      const { service, deps } = buildService({
        sendBookingRequestEmails: jest.fn().mockRejectedValue(new Error("mail down")),
      });

      await service.createBookingRequest(withNote({ phone: ` ${PHONE} ` }, "We arrive\r\nafter 22:00."));

      const [emailInput] = deps.sendBookingRequestEmails.mock.calls[0];
      expect(emailInput.hostNote).toEqual({ phone: PHONE, message: "We arrive\nafter 22:00." });
      expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
        expect.objectContaining({ guest_phone: PHONE, special_request: "We arrive\nafter 22:00." })
      );
      const elsewhere = JSON.stringify([
        emailInput.bookingInfo,
        deps.standaloneSiteEventRepository.recordEvent.mock.calls,
        consoleCalls.map((spy) => spy.mock.calls.map((args) => args.map((arg) => inspect(arg, { depth: 10 })))),
      ]);
      expect(consoleCalls[0]).toHaveBeenCalled();
      expect(elsewhere).not.toMatch(/12\.34|22:00/);
    });

    it("keeps the phone and message out of the log when storing the request fails", async () => {
      const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
      const queryFailure = Object.assign(new Error("could not serialize access"), {
        name: "QueryFailedError",
        code: "40001",
        query: "INSERT INTO booking ...",
        parameters: [PHONE, "We arrive after 22:00."],
      });
      const { service } = buildService({
        reservationRepository: {
          getByIdempotencyKey: jest.fn().mockResolvedValue(null),
          createPublicSiteBookingRequest: jest.fn().mockRejectedValue(queryFailure),
          assertNoBookingConflict: jest.fn().mockResolvedValue(true),
        },
      });

      await expectError(
        service.createBookingRequest(withNote({ phone: PHONE }, "We arrive after 22:00.")),
        "booking_service_unavailable"
      );

      const logged = JSON.stringify(errorSpy.mock.calls.map((args) => args.map((arg) => inspect(arg, { depth: 10 }))));
      expect(logged).toContain("could not serialize access");
      expect(logged).not.toMatch(/12\.34|22:00/);
    });

    it.each([
      ["absent", undefined, undefined, { phone: null, message: null }],
      ["null", null, null, { phone: null, message: null }],
      ["only spaces", "   ", " \n\t ", { phone: null, message: null }],
      ["at the limits", "123456", "m".repeat(2000), { phone: "123456", message: "m".repeat(2000) }],
      ["with 15 digits", "+123 456 789 012 345", "a", { phone: "+123 456 789 012 345", message: "a" }],
      [
        "of 32 characters",
        `+31 6 ${"- ".repeat(9)}12345678`,
        "a",
        { phone: `+31 6 ${"- ".repeat(9)}12345678`, message: "a" },
      ],
      ["with old line breaks and tabs", undefined, "a\rb\r\n\tc", { phone: null, message: "a\nb\n c" }],
      ["with many empty lines", undefined, "a\n\n\n\n\nb", { phone: null, message: "a\n\nb" }],
      [
        "with control and direction characters",
        undefined,
        "a\u0000\u0007b\u202Ec\u2028d\uFEFF",
        { phone: null, message: "abc\nd" },
      ],
      [
        "with HTML and header lines",
        undefined,
        "<script>x</script>\nSubject: hi",
        { phone: null, message: "<script>x</script>\nSubject: hi" },
      ],
    ])("accepts a phone and message %s", async (_label, phone, message, hostNote) => {
      const { service, deps } = buildService();

      await expect(service.createBookingRequest(withNote({ phone }, message))).resolves.toMatchObject({
        statusCode: 201,
      });

      expect(deps.sendBookingRequestEmails.mock.calls[0][0].hostNote).toEqual(hostNote);
    });

    it.each([
      ["a phone with a line break", { phone: "+31 6 1234\nBcc: x@example.com" }, undefined, "invalid_guest_phone"],
      ["a phone with letters", { phone: "call me 123456" }, undefined, "invalid_guest_phone"],
      ["a phone with a + inside", { phone: "31+612345678" }, undefined, "invalid_guest_phone"],
      ["a phone with 5 digits", { phone: "12-345" }, undefined, "invalid_guest_phone"],
      ["a phone with 16 digits", { phone: "1234567890123456" }, undefined, "invalid_guest_phone"],
      ["a phone of 33 characters", { phone: `+31 6 ${"- ".repeat(9)}123456789` }, undefined, "invalid_guest_phone"],
      ["a phone that is a number", { phone: 31612345678 }, undefined, "invalid_guest_phone"],
      ["a message of 2001 characters", {}, "m".repeat(2001), "invalid_guest_message"],
      ["a very long message", {}, "m".repeat(1_000_000), "invalid_guest_message"],
      ["a message that is not text", {}, { text: "hi" }, "invalid_guest_message"],
    ])("refuses %s with a 400 before reading anything", async (_label, guest, message, code) => {
      const { service, deps } = buildService();

      const promise = service.createBookingRequest(withNote(guest, message));

      await expect(promise).rejects.toMatchObject({ code, statusCode: 400 });
      await expect(promise).rejects.toThrow(
        code === "invalid_guest_phone" ? /phone number of 6 to 15 digits/ : /at most 2000 characters/
      );
      expect(deps.systemManagerRepository.getSystemManagerParameter).not.toHaveBeenCalled();
      expect(deps.standaloneSiteRepository.getSiteById).not.toHaveBeenCalled();
    });
  });

  describe("house rules acceptance", () => {
    it.each([
      ["accepted", true, NOW],
      ["not sent", undefined, null],
      ["refused", false, null],
      ["sent as text", "true", null],
    ])(
      "stores the moment of the request when the house rules are %s, and nothing otherwise",
      async (_, acceptsHouseRules, acceptedAt) => {
        const { service, deps } = buildService();

        await service.createBookingRequest({ ...REQUEST, acceptsHouseRules });

        expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
          expect.objectContaining({ createdat: NOW, house_rules_accepted_at: acceptedAt })
        );
      }
    );

    const findingRow = (acceptedAt) => ({
      reservationRepository: {
        getByIdempotencyKey: jest.fn().mockResolvedValue({ ...EXISTING_ROW, house_rules_accepted_at: acceptedAt }),
        createPublicSiteBookingRequest: jest.fn(),
        assertNoBookingConflict: jest.fn(),
      },
    });
    const losingTheRaceTo = (acceptedAt) => ({
      reservationRepository: {
        getByIdempotencyKey: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ ...EXISTING_ROW, house_rules_accepted_at: acceptedAt }),
        createPublicSiteBookingRequest: jest.fn().mockRejectedValue(uniqueViolation("booking_idempotency_key_unique")),
        assertNoBookingConflict: jest.fn().mockResolvedValue(true),
      },
    });

    it.each([
      ["a request stored without the acceptance is retried without it", null, undefined],
      ["a stored acceptance is sent again", NOW, true],
    ])("replays the stored request when %s", async (_, acceptedAt, acceptsHouseRules) => {
      const { service, deps } = buildService(findingRow(acceptedAt));

      const result = await service.createBookingRequest({ ...REQUEST, acceptsHouseRules });

      expect(result.response.publicBookingRef).toBe("DBW-EXISTINGAA");
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    it.each([
      ["the acceptance was added to a request stored without it", null, true],
      ["the acceptance was left out of a request stored with it", NOW, false],
    ])("answers idempotency_key_reused when %s after an unknown outcome", async (_, acceptedAt, acceptsHouseRules) => {
      const { service, deps } = buildService(findingRow(acceptedAt));

      await expectError(service.createBookingRequest({ ...REQUEST, acceptsHouseRules }), "idempotency_key_reused");
      expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
    });

    it.each([
      ["without the acceptance wins the insert race against one with it", null, true],
      ["with the acceptance wins the insert race against one without it", NOW, undefined],
    ])("answers idempotency_key_reused when a concurrent request %s", async (_, acceptedAt, acceptsHouseRules) => {
      const { service } = buildService(losingTheRaceTo(acceptedAt));

      await expectError(service.createBookingRequest({ ...REQUEST, acceptsHouseRules }), "idempotency_key_reused");
    });

    it("replays when a concurrent request with the same acceptance wins the insert race", async () => {
      const { service } = buildService(losingTheRaceTo(NOW));

      const result = await service.createBookingRequest({ ...REQUEST, acceptsHouseRules: true });

      expect(result.response.publicBookingRef).toBe("DBW-EXISTINGAA");
    });

    describe("when the quote says the listing has house rules", () => {
      const SETTING = "WEBSITE_BOOKING_REQUESTS_REQUIRE_HOUSE_RULES";
      const ASKING = {
        ...REQUEST,
        quoteToken: signWebsiteQuoteToken({ ...TOKEN_PAYLOAD, requiresHouseRules: true }, SECRET),
      };
      const buildWithSetting = (value, overrides) => {
        if (value === undefined) {
          delete process.env[SETTING];
        } else {
          process.env[SETTING] = value;
        }
        return buildService(overrides);
      };
      const requotingWith = (fields) => ({
        quoteRevalidationClient: {
          requoteSite: jest.fn().mockResolvedValue({
            ok: true,
            quote: { ...FRESH_QUOTE, quoteToken: signWebsiteQuoteToken({ ...TOKEN_PAYLOAD, ...fields }, SECRET) },
          }),
        },
      });

      afterEach(() => {
        delete process.env[SETTING];
      });

      it.each([undefined, false, "true"])(
        "refuses a new request with the acceptance sent as %j before checking the price or storing anything, when the setting is on",
        async (acceptsHouseRules) => {
          const { service, deps } = buildWithSetting("true");

          const request = service.createBookingRequest({ ...ASKING, acceptsHouseRules });

          await expect(request).rejects.toMatchObject({ code: "house_rules_not_accepted", statusCode: 422 });
          expect(deps.reservationRepository.getByIdempotencyKey).toHaveBeenCalledWith(ASKING.idempotencyKey);
          expect(deps.quoteRevalidationClient.requoteSite).not.toHaveBeenCalled();
          expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
        }
      );

      it("returns the stored request for an identical retry of a request stored without the acceptance, when the setting is on", async () => {
        process.env[SETTING] = "true";
        const { service, deps } = buildService(findingRow(null));

        const result = await service.createBookingRequest(ASKING);

        expect(result.response.publicBookingRef).toBe("DBW-EXISTINGAA");
        expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
      });

      it("stores a request with the acceptance when the setting is on", async () => {
        const { service, deps } = buildWithSetting("true");

        await service.createBookingRequest({ ...ASKING, acceptsHouseRules: true });

        expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
          expect.objectContaining({ house_rules_accepted_at: NOW })
        );
      });

      it.each([undefined, "false", "TRUE", "1"])(
        "takes a request without the acceptance while the setting is %j",
        async (value) => {
          const { service, deps } = buildWithSetting(value);

          await service.createBookingRequest(ASKING);

          expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
            expect.objectContaining({ house_rules_accepted_at: null })
          );
        }
      );

      describe("and the fingerprint of the list it was asked for", () => {
        const FINGERPRINT = "1d27328a";
        const ASKING_FOR_LIST = {
          ...REQUEST,
          quoteToken: signWebsiteQuoteToken(
            { ...TOKEN_PAYLOAD, requiresHouseRules: true, houseRulesFingerprint: FINGERPRINT },
            SECRET
          ),
          acceptsHouseRules: true,
        };

        it("stores a request accepted for the same list, when the setting is on", async () => {
          const { service, deps } = buildWithSetting(
            "true",
            requotingWith({ requiresHouseRules: true, houseRulesFingerprint: FINGERPRINT })
          );

          await service.createBookingRequest({ ...ASKING_FOR_LIST, houseRulesFingerprint: FINGERPRINT });

          expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalledWith(
            expect.objectContaining({ house_rules_accepted_at: NOW })
          );
        });

        it.each([
          ["another list", "8eff9f01"],
          ["no list", undefined],
          ["a list fingerprint that is not text", 489108106],
        ])(
          "refuses an acceptance sent for %s with house_rules_changed before checking the price, when the setting is on",
          async (_, houseRulesFingerprint) => {
            const { service, deps } = buildWithSetting("true");

            const request = service.createBookingRequest({ ...ASKING_FOR_LIST, houseRulesFingerprint });

            await expect(request).rejects.toMatchObject({
              code: "house_rules_changed",
              statusCode: 422,
              message: "The house rules have changed, please reload the page.",
            });
            expect(deps.quoteRevalidationClient.requoteSite).not.toHaveBeenCalled();
            expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
          }
        );

        it("asks for the acceptance first when it is missing", async () => {
          const { service } = buildWithSetting("true");

          const request = service.createBookingRequest({ ...ASKING_FOR_LIST, acceptsHouseRules: undefined });

          await expect(request).rejects.toMatchObject({ code: "house_rules_not_accepted" });
        });

        it("takes an acceptance with any fingerprint on an older quote that signed none, when the setting is on", async () => {
          const { service, deps } = buildWithSetting("true");

          await service.createBookingRequest({ ...ASKING, acceptsHouseRules: true, houseRulesFingerprint: "8eff9f01" });

          expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalled();
        });
      });

      describe("and a host who publishes new house rules between the quote and the request", () => {
        const PUBLISHED = { rules: [{ rule: "PetsAllowed", value: false }], checkIn: { checkIn: { from: "15:00" } } };
        const quotedFor = (listing) => ({
          requiresHouseRules: true,
          houseRulesFingerprint: fingerprintGuestHouseRules(listGuestHouseRules(listing)),
        });
        const REPUBLISHED = quotedFor({
          ...PUBLISHED,
          rules: [...PUBLISHED.rules, { rule: "QuietHours", value: "22:00" }],
        });
        const ACCEPTED_BEFORE = {
          ...REQUEST,
          quoteToken: signWebsiteQuoteToken({ ...TOKEN_PAYLOAD, ...quotedFor(PUBLISHED) }, SECRET),
          acceptsHouseRules: true,
          houseRulesFingerprint: quotedFor(PUBLISHED).houseRulesFingerprint,
        };

        it.each([
          ["accepted the rules from before", ACCEPTED_BEFORE],
          ["was quoted before the listing had house rules", REQUEST],
        ])("refuses a guest who %s with house_rules_changed, when the setting is on", async (_, request) => {
          const { service, deps } = buildWithSetting("true", requotingWith(REPUBLISHED));

          await expect(service.createBookingRequest(request)).rejects.toMatchObject({
            code: "house_rules_changed",
            statusCode: 422,
          });
          expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
        });

        it("takes the request while the setting is off", async () => {
          const { service, deps } = buildWithSetting(undefined, requotingWith(REPUBLISHED));

          await service.createBookingRequest(ACCEPTED_BEFORE);

          expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalled();
        });

        it("answers booking_service_unavailable when the live quote token can't be read, when the setting is on", async () => {
          const unreadable = {
            quoteRevalidationClient: {
              requoteSite: jest
                .fn()
                .mockResolvedValue({ ok: true, quote: { ...FRESH_QUOTE, quoteToken: "qtok_unreadable" } }),
            },
          };
          const { service, deps } = buildWithSetting("true", unreadable);

          await expect(service.createBookingRequest(REQUEST)).rejects.toMatchObject({
            code: "booking_service_unavailable",
          });
          expect(deps.reservationRepository.createPublicSiteBookingRequest).not.toHaveBeenCalled();
        });
      });

      it.each([
        ["an older quote without the field", TOKEN_PAYLOAD],
        ["a quote for a listing without house rules", { ...TOKEN_PAYLOAD, requiresHouseRules: false }],
      ])("takes a request without the acceptance on %s, with the setting on", async (_, payload) => {
        const { service, deps } = buildWithSetting("true");

        await service.createBookingRequest({ ...REQUEST, quoteToken: signWebsiteQuoteToken(payload, SECRET) });

        expect(deps.reservationRepository.createPublicSiteBookingRequest).toHaveBeenCalled();
      });
    });
  });

  describe("guest contact", () => {
    it.each([
      ["missing name", { name: "", email: "guest@example.com" }],
      ["missing email", { name: "Guest", email: "" }],
      ["malformed email", { name: "Guest", email: "not-an-email" }],
    ])("rejects %s as invalid_guest_contact", async (_label, guest) => {
      const { service } = buildService();
      await expectError(service.createBookingRequest({ ...REQUEST, guest }), "invalid_guest_contact");
    });
  });
});
