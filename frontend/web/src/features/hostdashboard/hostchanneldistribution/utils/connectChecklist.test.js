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

  test("an unknown OTA has no lines", () => {
    expect(describeConnectChecklist("Expedia")).toEqual([]);
  });
});

describe("describeConnectNote", () => {
  test("Vrbo tells the host to block the dates of existing Vrbo bookings, since Channex cannot import them", () => {
    expect(describeConnectNote("Vrbo")).toBe(
      "Existing Vrbo bookings are not copied to Domits. Block those dates in your Domits calendar before you connect."
    );
  });

  test.each(["BookingCom", "Airbnb", "Expedia"])("%s has no note", (otaCode) => {
    expect(describeConnectNote(otaCode)).toBeNull();
  });
});

describe("describeConnectNote", () => {
  test("Vrbo tells the host to block the dates of existing Vrbo bookings, since Channex cannot import them", () => {
    expect(describeConnectNote("Vrbo")).toBe(
      "Existing Vrbo bookings are not copied to Domits. Block those dates in your Domits calendar before you connect."
    );
  });

  test.each(["BookingCom", "Airbnb", "Expedia"])("%s has no note", (otaCode) => {
    expect(describeConnectNote(otaCode)).toBeNull();
  });
});
