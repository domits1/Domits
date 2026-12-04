import { importExistingBookings } from "../../.shared/channelManagement/services/channexExistingBookingsImport.js";

// #3582 and D5: bookings made on an OTA before its channel was connected are not in the Channex booking feed.
// When Domits first sees a channel active on a listing (or active again after a switch-off), it asks Channex to
// load the channel's future reservations; they then arrive through the booking webhook like new bookings.
const SECRET = { apiKey: "key-1" };

const channexWith = ({ channel, read = true, loaded = { success: true } } = {}) => ({
  getChannel: jest.fn().mockResolvedValue(
    read
      ? {
          success: true,
          channel: {
            channexChannelId: "c1",
            channelCode: "BDC",
            actions: ["load_future_reservations"],
            ratePlanMappings: [],
            ...channel,
          },
        }
      : { success: false, retryable: true, errorCode: "CHANNEX_CHANNEL_503" }
  ),
  loadFutureReservations: jest.fn().mockResolvedValue(loaded),
});

describe("importExistingBookings", () => {
  test("loads the future reservations of a whole Booking.com channel in one call", async () => {
    const channex = channexWith();

    await expect(importExistingBookings({ channex, secret: SECRET, channexChannelId: "c1" })).resolves.toEqual({
      done: true,
    });

    expect(channex.getChannel).toHaveBeenCalledWith(SECRET, "c1");
    expect(channex.loadFutureReservations).toHaveBeenCalledTimes(1);
    expect(channex.loadFutureReservations).toHaveBeenCalledWith(SECRET, "c1");
  });

  // Airbnb takes one listing per call; one Airbnb channel carries all of a host's listings.
  test("loads an Airbnb channel once per Airbnb listing in its mappings", async () => {
    const channex = channexWith({
      channel: {
        channelCode: "ABB",
        ratePlanMappings: [
          { id: "m1", ratePlanId: "r1", settings: { listing_id: "111" } },
          { id: "m2", ratePlanId: "r2", settings: { listing_id: "111" } },
          { id: "m3", ratePlanId: "r3", settings: { listing_id: "222" } },
          { id: "m4", ratePlanId: "r4", settings: null },
        ],
      },
    });

    await importExistingBookings({ channex, secret: SECRET, channexChannelId: "c1" });

    expect(channex.loadFutureReservations.mock.calls).toEqual([
      [SECRET, "c1", { listingId: "111" }],
      [SECRET, "c1", { listingId: "222" }],
    ]);
  });

  // Channex offers no import for Vrbo; the host is told on the card instead.
  test("a channel without the import action is done without a call", async () => {
    const channex = channexWith({ channel: { channelCode: "VRB", actions: [] } });

    await expect(importExistingBookings({ channex, secret: SECRET, channexChannelId: "c1" })).resolves.toEqual({
      done: true,
    });
    expect(channex.loadFutureReservations).not.toHaveBeenCalled();
  });

  // A temporary failure is tried again on the next load of the tab, so nothing is remembered yet.
  test.each([
    ["the channel cannot be read", { read: false }],
    ["Channex is busy", { loaded: { success: false, retryable: true, errorCode: "CHANNEX_LOAD_RESERVATIONS_503" } }],
  ])("when %s it asks to try again later and logs why", async (_name, options) => {
    const channex = channexWith(options);
    const log = { error: jest.fn() };

    await expect(importExistingBookings({ channex, secret: SECRET, channexChannelId: "c1", log })).resolves.toEqual({
      done: false,
    });
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining("CHANNEX_EXISTING_BOOKINGS_IMPORT_FAILED"));
  });

  // A refusal will not change by asking again; it is logged and the channel is still remembered.
  test("a refusal is logged and counts as done", async () => {
    const channex = channexWith({ loaded: { success: false, retryable: false, errorCode: "some_code" } });
    const log = { error: jest.fn() };

    await expect(importExistingBookings({ channex, secret: SECRET, channexChannelId: "c1", log })).resolves.toEqual({
      done: true,
    });
    expect(log.error).toHaveBeenCalledWith(expect.stringContaining("some_code"));
  });
});
