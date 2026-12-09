import { describe, expect, it, jest } from "@jest/globals";
import { TruviBookingScreener } from "../../functions/Truvi-Integration/business/truviBookingScreener.js";
import { ContactLookupError } from "../../functions/Truvi-Integration/data/userContactRepository.js";
import { TruviInputError } from "../../functions/Truvi-Integration/util/truviMapper.js";

const candidate = (overrides = {}) => ({
  booking: {
    id: "booking-1",
    arrivaldate: Date.UTC(2026, 11, 1),
    departuredate: Date.UTC(2026, 11, 5),
    createdat: Date.UTC(2026, 9, 6),
    guestname: "John Doe",
    guest_email: null,
  },
  property: { id: "property-1", title: "Villa Zon" },
  location: { street: "Kinderhuissingel", housenumber: 6, housenumberextension: "k", city: "Haarlem", country: "Netherlands", postalcode: "2013AS" },
  rules: [],
  guestId: "guest-1",
  hostId: "host-1",
  hostName: "Host BV",
  bookingSource: null,
  ...overrides,
});

const build = ({
  candidates = [candidate()],
  screen,
  guestEmail = "john@example.com",
  host = { name: "Host BV", email: "host@example.com" },
  logger = { warn: jest.fn() },
} = {}) => {
  const bookingRepository = { listBookingsToScreen: jest.fn(async () => candidates) };
  const screeningService = {
    screenBooking: jest.fn(screen || (async () => ({ providerAssessmentId: "v-1", status: "PASSED", flaggedReason: null }))),
  };
  const assessmentRepository = { saveResult: jest.fn(async () => ({})), markAttempt: jest.fn(async () => {}) };
  const contactLookup = { getGuestEmail: jest.fn(async () => guestEmail), getHost: jest.fn(async () => host) };
  const screener = new TruviBookingScreener({
    bookingRepository,
    screeningService,
    assessmentRepository,
    contactLookup,
    extendedAmount: 1000,
    logger,
  });
  return { screener, bookingRepository, screeningService, assessmentRepository, contactLookup, logger };
};

describe("TruviBookingScreener", () => {
  it("still screens a booking whose dates are not at UTC midnight, but counts and logs it without guest data", async () => {
    const booking = { ...candidate().booking, arrivaldate: Date.UTC(2026, 10, 30, 23), departuredate: Date.UTC(2026, 11, 5) };
    const { screener, screeningService, logger } = build({ candidates: [candidate({ booking })] });

    const summary = await screener.run({ now: 1000 });

    expect(screeningService.screenBooking).toHaveBeenCalledTimes(1);
    expect(summary.saved).toBe(1);
    expect(summary.notUtcMidnight).toBe(1);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    const logged = logger.warn.mock.calls[0][0];
    expect(JSON.parse(logged)).toEqual({ event: "TRUVI_DATE_NOT_UTC_MIDNIGHT", bookingId: "booking-1" });
    expect(logged).not.toMatch(/John|example\.com/);
  });

  it("refuses to start without an extendedAmount", () => {
    expect(() => new TruviBookingScreener({})).toThrow("extendedAmount is required");
  });

  it("screens a booking with the guest email and host from the lookup and saves the result", async () => {
    const { screener, bookingRepository, screeningService, assessmentRepository, contactLookup } = build();

    const summary = await screener.run({ limit: 5, now: 1000 });

    expect(bookingRepository.listBookingsToScreen).toHaveBeenCalledWith({ now: 1000, limit: 5 });
    expect(contactLookup.getGuestEmail).toHaveBeenCalledWith("guest-1");
    expect(contactLookup.getHost).toHaveBeenCalledWith("host-1");
    const input = screeningService.screenBooking.mock.calls[0][0];
    expect(input.booking.guest_email).toBe("john@example.com");
    expect(input.host).toEqual({ name: "Host BV", email: "host@example.com" });
    expect(input.protection).toEqual({ extendedAmount: 1000 });
    expect(input.channel).toBe("Direct web");
    expect(assessmentRepository.saveResult).toHaveBeenCalledWith({
      bookingId: "booking-1",
      result: { providerAssessmentId: "v-1", status: "PASSED", flaggedReason: null },
      arrivalDate: Date.UTC(2026, 11, 1),
      departureDate: Date.UTC(2026, 11, 5),
      now: 1000,
    });
    expect(summary).toEqual({ listed: 1, saved: 1, retryLater: 0, rejected: 0, notUtcMidnight: 0, gaveUp: 0, errors: [] });
  });

  it("sends Truvi the same time as the run, so one run uses one clock", async () => {
    const { screener, screeningService } = build();

    await screener.run({ now: Date.UTC(2026, 10, 9, 10, 0, 0) });

    expect(screeningService.screenBooking.mock.calls[0][0].now).toEqual(new Date(Date.UTC(2026, 10, 9, 10, 0, 0)));
  });

  it("keeps the email from the booking and uses the booking source as channel", async () => {
    const withEmail = candidate({ bookingSource: "Airbnb" });
    withEmail.booking.guest_email = "guest@example.com";
    const { screener, screeningService, contactLookup } = build({ candidates: [withEmail] });

    await screener.run({ now: 1000 });

    expect(contactLookup.getGuestEmail).not.toHaveBeenCalled();
    expect(screeningService.screenBooking.mock.calls[0][0].booking.guest_email).toBe("guest@example.com");
    expect(screeningService.screenBooking.mock.calls[0][0].channel).toBe("Airbnb");
  });

  const truviError = (status, message = "no") => async () => ({
    providerAssessmentId: null,
    status: "ERROR",
    flaggedReason: null,
    error: { status, message },
  });

  it.each([503, null, 408, 429])(
    "saves a RETRY row with one failed try after a %p, so the booking waits behind new ones and is tried again",
    async (status) => {
      const { screener, assessmentRepository } = build({ screen: truviError(status, "Truvi did not answer") });

      const summary = await screener.run({ now: 1000 });

      expect(assessmentRepository.saveResult).toHaveBeenCalledWith({
        bookingId: "booking-1",
        result: { providerAssessmentId: null, status: "RETRY", flaggedReason: null, error: { status, message: "Truvi did not answer" } },
        failedAttempts: 1,
        now: 1000,
      });
      expect(summary).toMatchObject({ saved: 0, retryLater: 1, gaveUp: 0 });
    }
  );

  it("counts up the failed tries of a booking that already waits for another try", async () => {
    const { screener, assessmentRepository } = build({
      candidates: [candidate({ failedAttempts: 3 })],
      screen: truviError(503),
    });

    await screener.run({ now: 1000 });

    expect(assessmentRepository.saveResult.mock.calls[0][0]).toMatchObject({ result: { status: "RETRY" }, failedAttempts: 4 });
  });

  it("gives up after the fifth failed try and saves an ERROR, so the booking stops coming back", async () => {
    const { screener, assessmentRepository } = build({
      candidates: [candidate({ failedAttempts: 4 })],
      screen: truviError(503, "Truvi failed with status 503"),
    });

    const summary = await screener.run({ now: 1000 });

    expect(assessmentRepository.saveResult).toHaveBeenCalledWith({
      bookingId: "booking-1",
      result: { providerAssessmentId: null, status: "ERROR", flaggedReason: null, error: { status: 503, message: "Truvi failed with status 503" } },
      now: 1000,
    });
    expect(summary).toMatchObject({ saved: 0, retryLater: 0, gaveUp: 1 });
    expect(summary.errors).toEqual([{ bookingId: "booking-1", message: "Truvi failed with status 503" }]);
  });

  it.each([401, 403])(
    "does not save or count a %p, because a wrong key would otherwise give every booking an ERROR",
    async (status) => {
      const { screener, assessmentRepository } = build({
        candidates: [candidate({ failedAttempts: 4 })],
        screen: truviError(status),
      });

      const summary = await screener.run({ now: 1000 });

      expect(assessmentRepository.saveResult).not.toHaveBeenCalled();
      expect(summary).toMatchObject({ retryLater: 1, gaveUp: 0 });
    }
  );

  it("saves an ERROR when Truvi rejects the request, so it is not sent again every run", async () => {
    const { screener, assessmentRepository } = build({
      screen: async () => ({ providerAssessmentId: null, status: "ERROR", flaggedReason: null, error: { status: 400, message: "bad" } }),
    });

    const summary = await screener.run({ now: 1000 });

    expect(assessmentRepository.saveResult).toHaveBeenCalledWith(
      expect.objectContaining({ result: expect.objectContaining({ status: "ERROR" }) })
    );
    expect(summary.saved).toBe(1);
  });

  it("saves SKIPPED without calling Truvi when the booking data is not usable", async () => {
    const { screener, screeningService, assessmentRepository } = build({ candidates: [candidate({ location: null })] });

    const summary = await screener.run({ now: 1000 });

    expect(screeningService.screenBooking).not.toHaveBeenCalled();
    const saved = assessmentRepository.saveResult.mock.calls[0][0].result;
    expect(saved.status).toBe("SKIPPED");
    expect(saved.error.message).toBe("Property has no location");
    expect(summary).toEqual({ listed: 1, saved: 1, retryLater: 0, rejected: 1, notUtcMidnight: 0, gaveUp: 0, errors: [] });
  });

  it("saves SKIPPED when the mapper refuses the booking", async () => {
    const { screener, assessmentRepository } = build({
      screen: async () => {
        throw new TruviInputError("Guest needs a first and a last name");
      },
    });

    const summary = await screener.run({ now: 1000 });

    expect(assessmentRepository.saveResult.mock.calls[0][0].result).toEqual(
      expect.objectContaining({ status: "SKIPPED", error: { status: null, message: "Guest needs a first and a last name" } })
    );
    expect(summary.rejected).toBe(1);
  });

  it.each([new TypeError("Cannot read properties of undefined"), new ReferenceError("x is not defined")])(
    "does not save a programming error like %p, but reports it so the run fails and the booking is tried again",
    async (bug) => {
      const { screener, assessmentRepository } = build({
        screen: async () => {
          throw bug;
        },
      });

      const summary = await screener.run({ now: 1000 });

      expect(assessmentRepository.saveResult).not.toHaveBeenCalled();
      expect(summary.errors).toEqual([{ bookingId: "booking-1", message: bug.message }]);
    }
  );

  it("does not save any other error, like a failed secret read, but reports it so the booking is tried again", async () => {
    const { screener, assessmentRepository } = build({
      screen: async () => {
        throw new Error("The Truvi secret could not be read");
      },
    });

    const summary = await screener.run({ now: 1000 });

    expect(assessmentRepository.saveResult).not.toHaveBeenCalled();
    expect(summary.errors).toEqual([{ bookingId: "booking-1", message: "The Truvi secret could not be read" }]);
  });

  describe("when the contact details of a booking cannot be read", () => {
    const withoutContacts = (overrides) => {
      const built = build(overrides);
      built.contactLookup.getGuestEmail.mockRejectedValueOnce(new ContactLookupError("GetUserInfo returned status 500"));
      return built;
    };

    it("saves a RETRY row without a failed try, so the booking waits behind the others and never gives up on an outage", async () => {
      const { screener, screeningService, assessmentRepository } = withoutContacts({ candidates: [candidate({ failedAttempts: null })] });

      const summary = await screener.run({ now: 1000 });

      expect(screeningService.screenBooking).not.toHaveBeenCalled();
      expect(assessmentRepository.saveResult).toHaveBeenCalledWith({
        bookingId: "booking-1",
        result: {
          providerAssessmentId: null,
          status: "RETRY",
          flaggedReason: null,
          error: { status: null, message: "Contact details could not be read" },
        },
        failedAttempts: 0,
        now: 1000,
      });
      expect(summary).toMatchObject({ saved: 0, errors: [{ bookingId: "booking-1", message: "GetUserInfo returned status 500" }] });
    });

    it.each([0, 4])("only moves a row with %p failed tries to the back, so its verification id and count stay", async (failedAttempts) => {
      const { screener, assessmentRepository } = withoutContacts({ candidates: [candidate({ failedAttempts })] });

      await screener.run({ now: 1000 });

      expect(assessmentRepository.markAttempt).toHaveBeenCalledWith({ bookingId: "booking-1", now: 1000 });
      expect(assessmentRepository.saveResult).not.toHaveBeenCalled();
    });

    it("reports both errors and goes on with the next booking when moving it fails too", async () => {
      const second = candidate();
      second.booking = { ...second.booking, id: "booking-2" };
      const { screener, assessmentRepository } = withoutContacts({ candidates: [candidate(), second] });
      assessmentRepository.saveResult.mockRejectedValueOnce(new Error("database down"));

      const summary = await screener.run({ now: 1000 });

      expect(summary.saved).toBe(1);
      expect(summary.errors).toEqual([
        { bookingId: "booking-1", message: "GetUserInfo returned status 500" },
        { bookingId: "booking-1", message: "database down" },
      ]);
    });
  });

  it("saves SKIPPED when the host has no email", async () => {
    const { screener, screeningService, assessmentRepository } = build({ host: null });

    await screener.run({ now: 1000 });

    expect(screeningService.screenBooking).not.toHaveBeenCalled();
    expect(assessmentRepository.saveResult.mock.calls[0][0].result).toEqual(expect.objectContaining({ status: "SKIPPED" }));
    expect(assessmentRepository.saveResult.mock.calls[0][0].result.error.message).toBe("Host has no email");
  });

  it("keeps going with the next booking when one fails to save", async () => {
    const second = candidate();
    second.booking = { ...second.booking, id: "booking-2" };
    const { screener, assessmentRepository } = build({ candidates: [candidate(), second] });
    assessmentRepository.saveResult.mockRejectedValueOnce(new Error("database down"));

    const summary = await screener.run({ now: 1000 });

    expect(assessmentRepository.saveResult).toHaveBeenCalledTimes(2);
    expect(summary.saved).toBe(1);
    expect(summary.errors).toEqual([{ bookingId: "booking-1", message: "database down" }]);
  });
});