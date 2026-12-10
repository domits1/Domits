import WhatsAppGuestMatcher from "./whatsappGuestMatcher.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const stay = (id, guestid, arrival, departure, guestPhone = null) => ({
  id,
  guestid,
  property_id: `property-of-${id}`,
  arrivaldate: arrival,
  departuredate: departure,
  guest_phone: guestPhone,
});

const createMatcher = ({ stays = [], profilePhones = {} } = {}) => {
  const bookings = { findStaysForHost: jest.fn(async () => stays) };
  const guestPhones = {
    getGuestPhone: jest.fn(async (guestId) => {
      const phone = profilePhones[guestId];
      if (phone instanceof Error) throw phone;
      return phone ?? null;
    }),
  };
  return { matcher: new WhatsAppGuestMatcher({ bookings, guestPhones, now: () => NOW }), bookings, guestPhones };
};

const findStay = (matcher, whatsappNumber = "31612345678") => matcher.findStay({ hostId: "host-1", whatsappNumber });

describe("WhatsAppGuestMatcher", () => {
  beforeEach(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("finds the stay whose guest has this number on their profile", async () => {
    const { matcher, bookings } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW - DAY, NOW + DAY), stay("booking-2", "guest-2", NOW, NOW + DAY)],
      profilePhones: { "guest-1": "+31 6 1234 5678", "guest-2": "+44 20 7946 0958" },
    });

    await expect(findStay(matcher)).resolves.toEqual({
      bookingId: "booking-1",
      guestId: "guest-1",
      propertyId: "property-of-booking-1",
    });
    expect(bookings.findStaysForHost).toHaveBeenCalledWith({
      hostId: "host-1",
      departedAfter: NOW - 14 * DAY,
      limit: 50,
    });
  });

  test("uses the phone on the booking and does not read the profile for that stay", async () => {
    const { matcher, guestPhones } = createMatcher({
      stays: [stay("booking-1", "site-guest-1", NOW + DAY, NOW + 3 * DAY, "0031 612345678")],
    });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: "booking-1", guestId: "site-guest-1" });
    expect(guestPhones.getGuestPhone).not.toHaveBeenCalled();
  });

  test("reads each guest's profile once", async () => {
    const { matcher, guestPhones } = createMatcher({
      stays: [
        stay("booking-1", "guest-1", NOW + DAY, NOW + 2 * DAY),
        stay("booking-2", "guest-1", NOW + 5 * DAY, NOW + 6 * DAY),
      ],
    });

    await findStay(matcher);

    expect(guestPhones.getGuestPhone).toHaveBeenCalledTimes(1);
  });

  test.each([
    [
      "the stay in progress",
      [
        [-1, 1],
        [5, 6],
      ],
      "booking-1",
    ],
    [
      "the next stay when none is in progress",
      [
        [-10, -8],
        [5, 6],
        [9, 10],
      ],
      "booking-2",
    ],
    [
      "the latest ended stay when none is in progress or upcoming",
      [
        [-12, -11],
        [-5, -3],
      ],
      "booking-2",
    ],
  ])("picks %s when the guest has several", async (_label, days, expected) => {
    const stays = days.map(([arrival, departure], index) =>
      stay(`booking-${index + 1}`, "guest-1", NOW + arrival * DAY, NOW + departure * DAY)
    );
    const { matcher } = createMatcher({ stays, profilePhones: { "guest-1": "+31612345678" } });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: expected });
  });

  test("finds nothing when two different guests have this number", async () => {
    const { matcher } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW, NOW + DAY), stay("booking-2", "guest-2", NOW, NOW + DAY)],
      profilePhones: { "guest-1": "+31612345678", "guest-2": "+31612345678" },
    });

    await expect(findStay(matcher)).resolves.toBeNull();
    expect(console.warn).toHaveBeenCalledWith("WHATSAPP_GUEST_MATCH_AMBIGUOUS", { hostId: "host-1", stays: 2 });
  });

  test("finds nothing when the booking only has a local number", async () => {
    const { matcher } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW, NOW + DAY, "06 1234 5678")],
      profilePhones: { "guest-1": "+31612345678" },
    });

    await expect(findStay(matcher)).resolves.toBeNull();
  });

  test.each([
    ["no number", null],
    ["a number with letters", "31abc"],
  ])("finds nothing and reads no stays for %s", async (_label, whatsappNumber) => {
    const { matcher, bookings } = createMatcher();

    await expect(findStay(matcher, whatsappNumber)).resolves.toBeNull();
    expect(bookings.findStaysForHost).not.toHaveBeenCalled();
  });

  test("still matches the other guests when one profile cannot be read", async () => {
    const { matcher } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW, NOW + DAY), stay("booking-2", "guest-2", NOW, NOW + DAY)],
      profilePhones: { "guest-1": new Error("GetUserInfo down"), "guest-2": "+31612345678" },
    });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: "booking-2" });
    expect(console.warn).toHaveBeenCalledWith("WHATSAPP_GUEST_MATCH_LOOKUP_FAILED", { hostId: "host-1", failed: 1 });
  });
});
