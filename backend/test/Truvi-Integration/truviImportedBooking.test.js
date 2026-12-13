import { describe, expect, it, jest } from "@jest/globals";
import { CHANNEX_BOOKING_PROFILE } from "../../functions/.shared/channelManagement/repositories/channexExternalBookingImportRepository.js";
import { SITEMINDER_BOOKING_PROFILE } from "../../functions/SiteMinder-Integration/util/reservationBookings.js";
import { TruviBookingScreener } from "../../functions/Truvi-Integration/business/truviBookingScreener.js";
import { TruviScreeningService } from "../../functions/Truvi-Integration/business/truviScreeningService.js";
import { UserContactRepository } from "../../functions/Truvi-Integration/data/userContactRepository.js";

const HOST_ID = "host-1";

const userInfoForAccountsOnly = jest.fn(async ({ input }) => {
  const { UserId } = JSON.parse(input.Payload);
  const answer =
    UserId === HOST_ID
      ? { statusCode: 200, body: JSON.stringify([{ Attributes: [{ Name: "email", Value: "host@example.com" }] }]) }
      : { statusCode: 500, body: "{}" };
  return { Payload: new TextEncoder().encode(JSON.stringify(answer)) };
});

const importedBooking = ({ guestIdPrefix }) => ({
  booking: {
    id: "booking-1",
    arrivaldate: Date.UTC(2027, 0, 10),
    departuredate: Date.UTC(2027, 0, 14),
    createdat: Date.UTC(2026, 11, 1),
    guestname: "John Doe",
    guest_email: null,
  },
  property: { id: "property-1", title: "Villa Zon" },
  location: { street: "Kinderhuissingel", housenumber: 6, city: "Haarlem", country: "Netherlands", postalcode: "2013AS" },
  rules: [],
  guestId: `${guestIdPrefix}:987654321`,
  hostId: HOST_ID,
  hostName: "Host BV",
  bookingSource: "Airbnb",
  failedAttempts: null,
});

describe("A booking imported from another channel", () => {
  it.each([
    ["Channex", CHANNEX_BOOKING_PROFILE],
    ["SiteMinder", SITEMINDER_BOOKING_PROFILE],
  ])("is saved as SKIPPED for %s, without looking up a guest account or calling Truvi, so it does not come back every run", async (_, profile) => {
    const apiClient = { createVerification: jest.fn() };
    const assessmentRepository = { saveResult: jest.fn(async () => ({})) };
    const screener = new TruviBookingScreener({
      bookingRepository: { listBookingsToScreen: jest.fn(async () => [importedBooking(profile)]) },
      screeningService: new TruviScreeningService({ apiClient }),
      assessmentRepository,
      contactLookup: new UserContactRepository({ client: { send: userInfoForAccountsOnly } }),
      extendedAmount: 1000,
    });

    const summary = await screener.run({ now: Date.UTC(2026, 11, 8) });

    expect(summary).toMatchObject({ saved: 1, rejected: 1, errors: [] });
    expect(assessmentRepository.saveResult.mock.calls[0][0].result).toMatchObject({
      status: "SKIPPED",
      error: { message: "Guest needs an email or a phone number" },
    });
    expect(apiClient.createVerification).not.toHaveBeenCalled();
  });
});
