import WhatsAppGuestMatcher from "./whatsappGuestMatcher.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY;
const stay = (id, guestid, arrival, departure) => ({
  id,
  guestid,
  property_id: `property-of-${id}`,
  arrivaldate: arrival,
  departuredate: departure,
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
      limit: 51,
    });
  });

  test("finds nothing when the host has more stays than are read, because a later one could have the same number", async () => {
    const stays = Array.from({ length: 51 }, (_, index) => stay(`booking-${index}`, `guest-${index}`, NOW, NOW + DAY));
    const { matcher, guestPhones } = createMatcher({ stays, profilePhones: { "guest-0": "+31612345678" } });

    await expect(findStay(matcher)).resolves.toBeNull();
    expect(guestPhones.getGuestPhone).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith("WHATSAPP_GUEST_MATCH_TOO_MANY_STAYS", { hostId: "host-1" });
  });

  test("does not look up website and channel guests, because they have no Domits profile", async () => {
    const noProfile = new Error("User does not exist.");
    const { matcher, guestPhones } = createMatcher({
      stays: [
        stay("booking-1", "guest-1", NOW - DAY, NOW + DAY),
        stay("booking-2", "dbw-0d9a", NOW, NOW + DAY),
        stay("booking-3", "CHANNEX_GUEST:res-1", NOW, NOW + DAY),
        stay("booking-4", "SITEMINDER_GUEST:res-2", NOW, NOW + DAY),
      ],
      profilePhones: {
        "guest-1": "+31612345678",
        "dbw-0d9a": noProfile,
        "CHANNEX_GUEST:res-1": noProfile,
        "SITEMINDER_GUEST:res-2": noProfile,
      },
    });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: "booking-1" });
    expect(guestPhones.getGuestPhone.mock.calls).toEqual([["guest-1"]]);
  });

  test("reads at most 10 profiles at the same time and still compares every guest", async () => {
    const stays = Array.from({ length: 25 }, (_, index) => stay(`booking-${index}`, `guest-${index}`, NOW, NOW + DAY));
    const { matcher, guestPhones } = createMatcher({ stays });
    let reading = 0;
    let mostAtOnce = 0;
    guestPhones.getGuestPhone.mockImplementation(async (guestId) => {
      reading += 1;
      mostAtOnce = Math.max(mostAtOnce, reading);
      await Promise.resolve();
      reading -= 1;
      return guestId === "guest-24" ? "+31612345678" : null;
    });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: "booking-24" });
    expect(mostAtOnce).toBe(10);
    expect(guestPhones.getGuestPhone).toHaveBeenCalledTimes(25);
  });

  test("stops reading profiles after a failed lookup, because there is no match anyway", async () => {
    const stays = Array.from({ length: 25 }, (_, index) => stay(`booking-${index}`, `guest-${index}`, NOW, NOW + DAY));
    const { matcher, guestPhones } = createMatcher({
      stays,
      profilePhones: { "guest-0": new Error("GetUserInfo down") },
    });

    await expect(findStay(matcher)).resolves.toBeNull();
    expect(guestPhones.getGuestPhone).toHaveBeenCalledTimes(10);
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

  test("picks the stay that ended last when ended stays overlap", async () => {
    const { matcher } = createMatcher({
      stays: [
        stay("booking-1", "guest-1", NOW - 12 * DAY, NOW - 2 * DAY),
        stay("booking-2", "guest-1", NOW - 5 * DAY, NOW - 3 * DAY),
      ],
      profilePhones: { "guest-1": "+31612345678" },
    });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: "booking-1" });
  });

  test("treats a checked-out stay as ended and picks the next one", async () => {
    const { matcher } = createMatcher({
      stays: [
        { ...stay("booking-1", "guest-1", NOW - DAY, NOW + DAY), checked_out_at: NOW - 60 * 60 * 1000 },
        stay("booking-2", "guest-1", NOW + 5 * DAY, NOW + 6 * DAY),
      ],
      profilePhones: { "guest-1": "+31612345678" },
    });

    await expect(findStay(matcher)).resolves.toMatchObject({ bookingId: "booking-2" });
  });

  test("picks the stay by the time the message was sent, not the time it arrived", async () => {
    const { matcher, bookings } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW - 3 * DAY, NOW - DAY), stay("booking-2", "guest-1", NOW, NOW + 2 * DAY)],
      profilePhones: { "guest-1": "+31612345678" },
    });

    const found = await matcher.findStay({ hostId: "host-1", whatsappNumber: "31612345678", sentAt: NOW - 2 * DAY });

    expect(found).toMatchObject({ bookingId: "booking-1" });
    expect(bookings.findStaysForHost).toHaveBeenCalledWith(expect.objectContaining({ departedAfter: NOW - 16 * DAY }));
  });

  test("finds nothing when two different guests have this number", async () => {
    const { matcher } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW, NOW + DAY), stay("booking-2", "guest-2", NOW, NOW + DAY)],
      profilePhones: { "guest-1": "+31612345678", "guest-2": "+31612345678" },
    });

    await expect(findStay(matcher)).resolves.toBeNull();
    expect(console.warn).toHaveBeenCalledWith("WHATSAPP_GUEST_MATCH_AMBIGUOUS", { hostId: "host-1", stays: 2 });
  });

  test("finds nothing when the profile only has a local number", async () => {
    const { matcher } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW, NOW + DAY)],
      profilePhones: { "guest-1": "06 1234 5678" },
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

  test("finds nothing when one profile cannot be read, because that guest could have the same number", async () => {
    const { matcher } = createMatcher({
      stays: [stay("booking-1", "guest-1", NOW, NOW + DAY), stay("booking-2", "guest-2", NOW, NOW + DAY)],
      profilePhones: {
        "guest-1": Object.assign(new Error("Not allowed"), { name: "AccessDeniedException" }),
        "guest-2": "+31612345678",
      },
    });

    await expect(findStay(matcher)).resolves.toBeNull();
    expect(console.warn).toHaveBeenCalledWith("WHATSAPP_GUEST_MATCH_LOOKUP_FAILED", {
      hostId: "host-1",
      failed: 1,
      reasons: ["AccessDeniedException"],
    });
  });
});
