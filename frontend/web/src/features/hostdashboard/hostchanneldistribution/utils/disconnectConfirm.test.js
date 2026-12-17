import { describeDisconnectConfirm } from "./disconnectConfirm";

const EXISTING = "Existing bookings stay valid, but changes to them will not reach Domits.";
const CLOSED = (name) =>
  `${name} will be disconnected. Your listing there will be closed for new bookings. ${EXISTING}`;
const AIRBNB_WARNING =
  "Your listing will reopen on Airbnb with Airbnb's own prices and calendar. Snooze or unlist it on Airbnb first, or you may get double bookings.";

describe("describeDisconnectConfirm", () => {
  test.each([
    ["BookingCom", "Booking.com", "in the Booking.com extranet"],
    ["Vrbo", "Vrbo", "in your Vrbo calendar"],
    ["Expedia", "Expedia", "in Expedia Partner Central"],
    ["Agoda", "Agoda", "in Agoda YCS"],
    ["TripCom", "Trip.com", "in Trip.com eBooking"],
    ["HopperHomes", "Hopper Homes", "on Hopper Homes"],
  ])(
    "%s: the title, what happens, where to reopen the dates, and that it can be turned on again, with no checkbox",
    (otaCode, name, place) => {
      expect(describeDisconnectConfirm({ otaCode, upcomingBookingCount: 0 })).toEqual({
        title: `Turn off ${name}?`,
        lines: [
          CLOSED(name),
          `To keep selling on ${name} yourself, reopen your dates ${place}.`,
          `You can turn ${name} on again later.`,
        ],
        requiredCheckbox: null,
        confirmLabel: "Turn off",
      });
    }
  );

  test("Airbnb: says the listing reopens with Airbnb's own prices and calendar, and asks for a checkbox", () => {
    expect(describeDisconnectConfirm({ otaCode: "Airbnb", upcomingBookingCount: 0 })).toEqual({
      title: "Turn off Airbnb?",
      lines: [`Airbnb will be disconnected. ${EXISTING}`, AIRBNB_WARNING, "You can turn Airbnb on again later."],
      requiredCheckbox: "I have snoozed or unlisted this listing on Airbnb.",
      confirmLabel: "Turn off",
    });
  });

  test("Airbnb never claims the listing is closed for new bookings, and gives no reopen-your-dates advice", () => {
    const { lines } = describeDisconnectConfirm({ otaCode: "Airbnb", upcomingBookingCount: 2 });

    expect(lines.join(" ")).not.toMatch(/closed for new bookings|reopen your dates/);
  });

  test.each(["BookingCom", "Vrbo", "Expedia"])("%s has no required checkbox", (otaCode) => {
    expect(describeDisconnectConfirm({ otaCode, upcomingBookingCount: 0 }).requiredCheckbox).toBeNull();
  });

  test.each(["Airbnb", "BookingCom", "Vrbo"])("%s's text does not mention how long it takes", (otaCode) => {
    const { lines, requiredCheckbox } = describeDisconnectConfirm({ otaCode, upcomingBookingCount: 1 });

    expect([...lines, requiredCheckbox].join(" ")).not.toMatch(/minute|hour|two/i);
  });

  test.each([
    [1, "You have 1 upcoming booking from Airbnb."],
    [2, "You have 2 upcoming bookings from Airbnb."],
    [12, "You have 12 upcoming bookings from Airbnb."],
  ])("with %i upcoming bookings it adds: %s", (count, sentence) => {
    const { lines } = describeDisconnectConfirm({ otaCode: "Airbnb", upcomingBookingCount: count });

    expect(lines).toContain(sentence);
    expect(lines).toHaveLength(4);
  });

  test("the upcoming bookings line follows the sentence about existing bookings", () => {
    const { lines } = describeDisconnectConfirm({ otaCode: "Vrbo", upcomingBookingCount: 3 });

    expect(lines[0]).toBe(CLOSED("Vrbo"));
    expect(lines[1]).toBe("You have 3 upcoming bookings from Vrbo.");
  });

  test.each([
    ["zero", 0],
    ["a negative number", -2],
    ["not a number", Number.NaN],
    ["a fraction", 1.5],
    ["missing", undefined],
    ["text", "3"],
  ])("%s adds no upcoming bookings line", (_name, count) => {
    const { lines } = describeDisconnectConfirm({ otaCode: "Airbnb", upcomingBookingCount: count });

    expect(lines).toHaveLength(3);
    expect(lines.join(" ")).not.toContain("upcoming");
  });

  test("an OTA Domits does not know still gets a complete text, with its code as name", () => {
    const { title, lines } = describeDisconnectConfirm({ otaCode: "Holidu", upcomingBookingCount: 0 });

    expect(title).toBe("Turn off Holidu?");
    expect(lines).toContain("To keep selling on Holidu yourself, reopen your dates on Holidu.");
  });

  describe("a channel switched off outside Domits", () => {
    const outside = { label: "NEEDS_ATTENTION", attentionReason: "DISCONNECTED_OUTSIDE_DOMITS" };

    test.each([
      ["BookingCom", "Booking.com"],
      ["Airbnb", "Airbnb"],
      ["Vrbo", "Vrbo"],
    ])("%s: its own title and text, no checkbox, and Confirm as the button", (otaCode, name) => {
      expect(describeDisconnectConfirm({ otaCode, upcomingBookingCount: 3, ...outside })).toEqual({
        title: `${name} was switched off outside Domits`,
        lines: [
          `Domits will stop showing it as connected. Your dates on ${name} stay as they are, so close them there yourself if you no longer want bookings.`,
        ],
        requiredCheckbox: null,
        confirmLabel: "Confirm",
      });
    });

    test.each([
      ["DISCONNECT_FAILED", "NEEDS_ATTENTION", "DISCONNECT_FAILED"],
      ["no reason", "NEEDS_ATTENTION", null],
      ["an unknown reason", "NEEDS_ATTENTION", "SOMETHING_NEW"],
      ["the outside reason on a LIVE card", "LIVE", "DISCONNECTED_OUTSIDE_DOMITS"],
      ["the outside reason without a label", undefined, "DISCONNECTED_OUTSIDE_DOMITS"],
    ])("%s gets the normal confirm", (_name, label, attentionReason) => {
      const result = describeDisconnectConfirm({ otaCode: "Vrbo", upcomingBookingCount: 0, label, attentionReason });

      expect(result.title).toBe("Turn off Vrbo?");
      expect(result.confirmLabel).toBe("Turn off");
    });
  });
});
