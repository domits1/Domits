import { describe, expect, jest, test } from "@jest/globals";

jest.mock("../../functions/.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { VillaAvailabilityRepository } = require("../../functions/SiteMinder-Integration/data/villaAvailabilityRepository.js");

const setup = () => {
  const sources = {
    readWindows: jest.fn(async () => ["windows"]),
    readOverrides: jest.fn(async () => ["overrides"]),
    bookings: { listActiveBookingsOverlappingRange: jest.fn(async () => ["bookings"]) },
  };
  return { sources, repository: new VillaAvailabilityRepository(sources) };
};

describe("VillaAvailabilityRepository", () => {
  test("reads the windows, the calendar and the bookings of the nights, the last night included", async () => {
    const { sources, repository } = setup();

    await expect(repository.read("villa-1", ["2027-02-27", "2027-02-28"])).resolves.toEqual({
      windows: ["windows"],
      overrides: ["overrides"],
      bookings: ["bookings"],
    });

    expect(sources.readWindows).toHaveBeenCalledWith("villa-1");
    expect(sources.readOverrides).toHaveBeenCalledWith("villa-1", 20270227, 20270228);
    expect(sources.bookings.listActiveBookingsOverlappingRange).toHaveBeenCalledWith(
      "villa-1",
      Date.UTC(2027, 1, 27),
      Date.UTC(2027, 2, 1)
    );
  });

  test.each([["readWindows"], ["readOverrides"]])("fails when %s fails, so a villa is never sent as open on half the facts", async (name) => {
    const { sources, repository } = setup();
    sources[name].mockRejectedValue(new Error("database down"));

    await expect(repository.read("villa-1", ["2027-02-27"])).rejects.toThrow("database down");
  });

  test("fails when the bookings cannot be read, so a booked night is never sent as open", async () => {
    const { sources, repository } = setup();
    sources.bookings.listActiveBookingsOverlappingRange.mockRejectedValue(new Error("database down"));

    await expect(repository.read("villa-1", ["2027-02-27"])).rejects.toThrow("database down");
  });
});
