import { bookingPlatformOf, findHiddenPlatforms, isThreadHidden } from "./inboxPlatforms.js";

const off = (...platforms) => platforms.map((platform) => ({ platform, enabled: false }));
const on = (...platforms) => platforms.map((platform) => ({ platform, enabled: true }));
const BOOKING_PLATFORMS = ["BOOKING_COM", "AIRBNB", "VRBO", "EXPEDIA"];

describe("inboxPlatforms", () => {
  test.each([
    ["BookingCom", "BOOKING_COM"],
    ["Booking.com", "BOOKING_COM"],
    ["Airbnb", "AIRBNB"],
    ["AirBNB", "AIRBNB"],
    ["VRBO", "VRBO"],
    ["Expedia", "EXPEDIA"],
    ["Hostelworld", null],
    ["", null],
    [null, null],
  ])("reads booking source %s as %s", (source, platform) => {
    expect(bookingPlatformOf(source)).toBe(platform);
  });

  test("hides nothing when nothing is saved", () => {
    expect(findHiddenPlatforms([]).size).toBe(0);
  });

  test("hides only the booking platform that is switched off", () => {
    expect([...findHiddenPlatforms(off("BOOKING_COM"))]).toEqual(["BOOKING_COM"]);
  });

  test("lets booking platforms without their own choice follow CHANNEX", () => {
    const hidden = findHiddenPlatforms([...off("CHANNEX"), ...on("AIRBNB")]);

    expect([...hidden]).toEqual(["CHANNEX", "BOOKING_COM", "VRBO", "EXPEDIA"]);
  });

  test("never hides Domits", () => {
    expect(findHiddenPlatforms(off("DOMITS")).size).toBe(0);
  });

  test("hides a Channex thread by the platform of its booking", () => {
    const hidden = findHiddenPlatforms(off("BOOKING_COM"));

    expect(isThreadHidden("CHANNEX", "BookingCom", hidden)).toBe(true);
    expect(isThreadHidden("CHANNEX", "Airbnb", hidden)).toBe(false);
  });

  test.each([null, "Hostelworld"])("hides a Channex thread with source %s only when every booking platform is off", (source) => {
    expect(isThreadHidden("CHANNEX", source, findHiddenPlatforms(off("BOOKING_COM", "AIRBNB", "VRBO")))).toBe(false);
    expect(isThreadHidden("CHANNEX", source, findHiddenPlatforms(off(...BOOKING_PLATFORMS)))).toBe(true);
    expect(isThreadHidden("CHANNEX", source, findHiddenPlatforms(off("CHANNEX")))).toBe(true);
  });

  test("ignores the booking source of a thread from another channel", () => {
    expect(isThreadHidden("WHATSAPP", "BookingCom", findHiddenPlatforms(off("BOOKING_COM")))).toBe(false);
    expect(isThreadHidden("WHATSAPP", null, findHiddenPlatforms(off("WHATSAPP")))).toBe(true);
  });
});
