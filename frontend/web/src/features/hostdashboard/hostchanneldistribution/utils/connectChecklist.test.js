import { describeConnectChecklist, describeConnectNote } from "./connectChecklist";

describe("describeConnectChecklist", () => {
  test("Booking.com: Channex chosen as connectivity provider, without an issue number", () => {
    expect(describeConnectChecklist("BookingCom")).toEqual([
      "I selected Channex as connectivity provider in the Booking.com Extranet",
    ]);
  });

  test("Airbnb: one line for the account owner and one for other channel managers", () => {
    expect(describeConnectChecklist("Airbnb")).toEqual([
      "I am the owner of the Airbnb account, not a co-host",
      "No other channel manager is connected to this listing",
    ]);
  });

  test("Vrbo: one line for another property management system and one for iCal links", () => {
    expect(describeConnectChecklist("Vrbo")).toEqual([
      "My Vrbo account is not linked to another property management system",
      "I removed all iCal links from this Vrbo listing",
    ]);
  });

  test.each(["BookingCom", "Airbnb", "Vrbo"])(
    "%s no longer asks to disconnect only with the switch: the Channex screen says it itself",
    (otaCode) => {
      expect(describeConnectChecklist(otaCode).join(" ")).not.toMatch(/disconnect/i);
    }
  );

  // #4322: the platform lines name Channex, because the host picks it by that name on the platform.
  test.each([
    ["Expedia", ["In Expedia Partner Central, I chose Channex for rates, availability and reservations"]],
    ["Agoda", ["In Agoda YCS, I turned on channel manager mode and chose Channex"]],
    ["TripCom", ["In Trip.com eBooking, I chose Channex in Connectivity Settings"]],
    [
      "HopperHomes",
      [
        "I signed up for Hopper Homes and chose Channex as my software",
        "No other channel manager is connected to this listing",
      ],
    ],
  ])("%s: what the host confirms before connecting", (otaCode, lines) => {
    expect(describeConnectChecklist(otaCode)).toEqual(lines);
  });

  // Without a line the Continue button works at once, so a platform a host can connect must have one.
  test.each(["BookingCom", "Airbnb", "Vrbo", "Expedia", "Agoda", "TripCom", "HopperHomes"])(
    "%s has at least one line",
    (otaCode) => {
      expect(describeConnectChecklist(otaCode).length).toBeGreaterThan(0);
    }
  );

  test("an unknown platform has no lines", () => {
    expect(describeConnectChecklist("GoogleVacationRentals")).toEqual([]);
  });
});

describe("describeConnectNote", () => {
  test("Vrbo tells the host to block the dates of existing Vrbo bookings, since Channex cannot import them", () => {
    expect(describeConnectNote("Vrbo")).toBe(
      "Existing Vrbo bookings are not copied to Domits. Block those dates in your Domits calendar before you connect."
    );
  });

  // #4322: Channex cannot import existing Agoda and Hopper Homes bookings either.
  test("Agoda tells the host to block the dates of existing Agoda bookings", () => {
    expect(describeConnectNote("Agoda")).toBe(
      "Existing Agoda bookings are not copied to Domits. Block those dates in your Domits calendar before you connect."
    );
  });

  test("Hopper Homes says prices are shown in US dollars, and to block the dates of existing bookings", () => {
    expect(describeConnectNote("HopperHomes")).toBe(
      "Hopper Homes shows prices in US dollars, so other currencies are converted. Existing Hopper Homes bookings are not copied to Domits. Block those dates in your Domits calendar before you connect."
    );
  });

  test.each(["BookingCom", "Airbnb", "Expedia", "TripCom"])("%s has no note", (otaCode) => {
    expect(describeConnectNote(otaCode)).toBeNull();
  });
});
