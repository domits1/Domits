import { describeConnectChecklist, describeConnectNote } from "./connectChecklist";

const DISCONNECT_LINE = "I will disconnect only with the switch on this page";

describe("describeConnectChecklist", () => {
  test.each([
    ["BookingCom", "Booking.com extranet"],
    ["Airbnb", "owner of the Airbnb account"],
    ["Vrbo", "not linked to another property management system"],
  ])("%s has its own prerequisite first and the disconnect line last", (otaCode, expectedPart) => {
    const lines = describeConnectChecklist(otaCode);

    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(expectedPart);
    expect(lines.at(-1)).toBe(DISCONNECT_LINE);
  });

  test("Booking.com names the Channex connectivity provider choice, without an issue number", () => {
    expect(describeConnectChecklist("BookingCom")[0]).toBe(
      "I chose Channex as my connectivity provider in the Booking.com extranet"
    );
  });

  test("an unknown OTA still gets the disconnect line, so it is never skipped", () => {
    expect(describeConnectChecklist("Expedia")).toEqual([DISCONNECT_LINE]);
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
