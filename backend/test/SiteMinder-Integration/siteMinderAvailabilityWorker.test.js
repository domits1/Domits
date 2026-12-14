import { describe, expect, jest, test } from "@jest/globals";

jest.mock("../../functions/.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const { SiteMinderAvailabilityWorker } = require("../../functions/SiteMinder-Integration/business/siteMinderAvailabilityWorker.js");
const { SiteMinderMappingError } = require("../../functions/SiteMinder-Integration/business/siteMinderMappingService.js");
const { SiteMinderSoapError } = require("../../functions/SiteMinder-Integration/data/siteMinderSoapClient.js");

const NOW = Date.UTC(2027, 2, 1, 12);
const MINUTE = 60_000;

const row = (id, overrides = {}) => ({ id, dateFrom: 20270310, dateTo: 20270312, attemptCount: 1, ...overrides });
const otaError = (type, status = 200) => new SiteMinderSoapError(status, [{ type, code: 321, message: "no" }]);
const soapFault = () => new SiteMinderSoapError(500, [{ type: "SoapFault", code: null, message: "Authentication failed" }]);
const timeout = () => new SiteMinderSoapError(null, [{ type: null, code: null, message: "did not answer" }]);
const unreadable = (status) => new SiteMinderSoapError(status, [{ type: null, code: null, message: "Unrecognised SiteMinder response" }]);
const conflict = () => Object.assign(new Error("change conflicts with another transaction"), { code: "40001" });

const setup = ({ rowsByVilla = { "villa-1": [row("row-1")] }, links, push = async () => ({ success: true }) } = {}) => {
  const order = [];
  const step = (name, work) => jest.fn(async (...args) => (order.push(name), work(...args)));
  const clock = { now: NOW };

  const queue = {
    recoverStale: jest.fn(async () => []),
    listDueProperties: jest.fn(async () => Object.keys(rowsByVilla)),
    claim: step("claim", async (villaId) => rowsByVilla[villaId]),
    markProcessed: step("markProcessed", async () => 1),
    markSkipped: jest.fn(async () => 1),
    markFailed: jest.fn(async () => 1),
    retryLater: jest.fn(async () => 1),
    cleanup: jest.fn(async () => 0),
  };
  const villas = {
    read: step("read", async () => ({
      windows: [{ availableStartDate: 20270301, availableEndDate: 20270331 }],
      overrides: [],
      bookings: [{ arrivaldate: Date.UTC(2027, 2, 11), departuredate: Date.UTC(2027, 2, 12), status: "Paid" }],
    })),
  };
  const inventory = { pushAvailability: step("push", push) };
  const locks = {
    tryAcquireLock: step("lock", async () => ({ acquired: true })),
    releaseLock: step("unlock", async () => undefined),
  };
  const roomTypeRows =
    links ?? Object.keys(rowsByVilla).map((villaId) => ({ domitsPropertyId: villaId, externalPropertyId: "HOTEL-1", externalRoomTypeId: `ROOM-${villaId}`, status: "ACTIVE" }));
  const accounts = { getById: jest.fn(async (id) => ({ id, channel: id === "sm-account" ? "SITEMINDER" : "CHANNEX" })) };
  const props = {
    listActiveByDomitsPropertyId: jest.fn(async (villaId) => [
      { domitsPropertyId: villaId, externalPropertyId: "CHANNEX-PROPERTY", integrationAccountId: "cx-account" },
      { domitsPropertyId: villaId, externalPropertyId: "HOTEL-1", integrationAccountId: "sm-account" },
    ]),
  };
  const channexRoomTypes = Object.keys(rowsByVilla).map((villaId) => ({
    domitsPropertyId: villaId,
    externalPropertyId: "CHANNEX-PROPERTY",
    externalRoomTypeId: "CHANNEX-ROOM",
    status: "ACTIVE",
  }));
  const roomTypes = {
    listByAccountId: jest.fn(async (accountId) => (accountId === "sm-account" ? roomTypeRows : channexRoomTypes)),
  };
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
  const worker = new SiteMinderAvailabilityWorker({
    queue, villas, inventory, locks, accounts, props, roomTypes, logger, now: () => clock.now, random: () => 0,
  });
  return { accounts, clock, inventory, locks, logger, order, props, queue, roomTypeRows, villas, worker };
};

describe("SiteMinderAvailabilityWorker", () => {
  test("sends the current state of the changed nights and marks the rows as sent", async () => {
    const { inventory, queue, villas, worker } = setup({
      rowsByVilla: { "villa-1": [row("row-1"), row("row-2", { dateFrom: 20270312, dateTo: 20270313 })] },
    });

    const summary = await worker.run();

    expect(villas.read).toHaveBeenCalledWith("villa-1", ["2027-03-10", "2027-03-11", "2027-03-12", "2027-03-13"]);
    expect(inventory.pushAvailability).toHaveBeenCalledWith({
      hotelCode: "HOTEL-1",
      items: [
        { roomTypeCode: "ROOM-villa-1", start: "2027-03-10", end: "2027-03-10", bookingLimit: 1 },
        { roomTypeCode: "ROOM-villa-1", start: "2027-03-11", end: "2027-03-11", bookingLimit: 0 },
        { roomTypeCode: "ROOM-villa-1", start: "2027-03-12", end: "2027-03-13", bookingLimit: 1 },
      ],
    });
    expect(queue.markProcessed).toHaveBeenCalledWith(["row-1", "row-2"], { now: NOW });
    expect(summary).toMatchObject({ villas: 1, sent: 1, needsAttention: 0, stoppedEarly: false });
  });

  test("claims the rows before it reads the villa, so a change made meanwhile keeps its own row for the next run", async () => {
    const { order, worker } = setup();

    await worker.run();

    expect(order).toEqual(["lock", "claim", "read", "push", "markProcessed", "unlock"]);
  });

  test("leaves a villa another run is working on alone, so an older answer never lands after a newer one", async () => {
    const { locks, queue, inventory, worker } = setup();
    locks.tryAcquireLock.mockResolvedValue({ acquired: false });

    const summary = await worker.run();

    expect(locks.tryAcquireLock).toHaveBeenCalledWith("sm-account", "siteminder_ari:villa-1", { staleBeforeMs: NOW - 5 * MINUTE });
    expect(queue.claim).not.toHaveBeenCalled();
    expect(inventory.pushAvailability).not.toHaveBeenCalled();
    expect(locks.releaseLock).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ busy: 1, needsAttention: 0 });
  });

  test.each([["tryAcquireLock"], ["claim"]])("treats a lost DSQL race in %s as another run being busy", async (method) => {
    const { locks, queue, worker } = setup();
    (method === "claim" ? queue.claim : locks.tryAcquireLock).mockRejectedValue(conflict());

    await expect(worker.run()).resolves.toMatchObject({ busy: 1, needsAttention: 0 });
  });

  test("tries again to mark the rows as sent after a lost DSQL race, so the same nights are not sent twice", async () => {
    const { inventory, queue, worker } = setup();
    queue.markProcessed.mockRejectedValueOnce(conflict());

    await expect(worker.run()).resolves.toMatchObject({ sent: 1, needsAttention: 0 });
    expect(queue.markProcessed).toHaveBeenCalledTimes(2);
    expect(inventory.pushAvailability).toHaveBeenCalledTimes(1);
  });

  test("raises no alarm when it keeps losing that race, because SiteMinder already has the nights", async () => {
    const { locks, queue, worker } = setup();
    queue.markProcessed.mockRejectedValue(conflict());

    await expect(worker.run()).resolves.toMatchObject({ busy: 1, retryLater: 0, needsAttention: 0 });
    expect(queue.retryLater).not.toHaveBeenCalled();
    expect(locks.releaseLock).toHaveBeenCalled();
  });

  test("gives the rows back when reading the villa loses a DSQL race, so the next run sends them instead of waiting five minutes", async () => {
    const { inventory, queue, villas, worker } = setup();
    villas.read.mockRejectedValueOnce(conflict());

    await expect(worker.run()).resolves.toMatchObject({ busy: 1, retryLater: 0, needsAttention: 0 });

    expect(queue.retryLater).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "DSQL_CONFLICT", nextAttemptAt: NOW });
    expect(inventory.pushAvailability).not.toHaveBeenCalled();
  });

  test("skips the rows of a villa that is no longer linked to SiteMinder", async () => {
    const { inventory, queue, worker } = setup({ links: [] });

    const summary = await worker.run();

    expect(queue.markSkipped).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "NOT_LINKED" });
    expect(inventory.pushAvailability).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ skipped: 1, needsAttention: 0 });
  });

  test.each([
    ["a room type the host turned off", { status: "INACTIVE" }],
    ["a room type of another villa", { domitsPropertyId: "villa-9" }],
    ["a room type of another hotel", { externalPropertyId: "HOTEL-9" }],
  ])("does not count %s as a link", async (_label, overrides) => {
    const link = { domitsPropertyId: "villa-1", externalPropertyId: "HOTEL-1", externalRoomTypeId: "ROOM", status: "ACTIVE", ...overrides };
    const { queue, worker } = setup({ links: [link] });

    await worker.run();

    expect(queue.markSkipped).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "NOT_LINKED" });
  });

  test("gives the rows back when the villa was linked just before they were claimed, so its full sync is not lost", async () => {
    const link = { domitsPropertyId: "villa-1", externalPropertyId: "HOTEL-1", externalRoomTypeId: "ROOM", status: "ACTIVE" };
    const { inventory, queue, roomTypeRows, worker } = setup({ links: [] });
    queue.claim.mockImplementation(async () => (roomTypeRows.push(link), [row("row-1")]));

    const summary = await worker.run();

    expect(queue.retryLater).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "LINK_CHANGED", nextAttemptAt: NOW });
    expect(queue.markSkipped).not.toHaveBeenCalled();
    expect(inventory.pushAvailability).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ busy: 1, needsAttention: 0 });
  });

  test("sends to the new room type when the villa was linked to another one just before its rows were claimed", async () => {
    const { inventory, queue, roomTypeRows, worker } = setup();
    queue.claim.mockImplementation(async () => {
      roomTypeRows[0] = { ...roomTypeRows[0], externalRoomTypeId: "ROOM-NEW" };
      return [row("row-1")];
    });

    await worker.run();

    const { items } = inventory.pushAvailability.mock.calls[0][0];
    expect(new Set(items.map(({ roomTypeCode }) => roomTypeCode))).toEqual(new Set(["ROOM-NEW"]));
  });

  test("refuses a villa with two room types, because selling both would sell the villa twice", async () => {
    const link = { domitsPropertyId: "villa-1", externalPropertyId: "HOTEL-1", status: "ACTIVE" };
    const { inventory, queue, worker } = setup({ links: [{ ...link, externalRoomTypeId: "A" }, { ...link, externalRoomTypeId: "B" }] });

    const summary = await worker.run();

    expect(queue.markFailed).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "SITEMINDER_ROOM_TYPE_AMBIGUOUS" });
    expect(inventory.pushAvailability).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ failed: 1, needsAttention: 1 });
  });

  test("skips rows whose nights have all passed", async () => {
    const { inventory, queue, worker } = setup({ rowsByVilla: { "villa-1": [row("row-1", { dateFrom: 20270201, dateTo: 20270228 })] } });

    await worker.run();

    expect(queue.markSkipped).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "DATES_PASSED" });
    expect(inventory.pushAvailability).not.toHaveBeenCalled();
  });

  test.each([
    ["SiteMinder refuses the message", () => otaError(3), "SITEMINDER_REFUSED"],
    ["the room type is not in the mapping", () => new SiteMinderMappingError("SITEMINDER_UNKNOWN_CODES", "x"), "SITEMINDER_UNKNOWN_CODES"],
    ["the hotel is not in the mapping", () => new SiteMinderMappingError("SITEMINDER_HOTEL_NOT_MAPPED", "x"), "SITEMINDER_HOTEL_NOT_MAPPED"],
  ])("gives up at once and asks for attention when %s", async (_label, error, reason) => {
    const { queue, locks, worker } = setup({ push: async () => { throw error(); } });

    const summary = await worker.run();

    expect(queue.markFailed).toHaveBeenCalledWith(["row-1"], { now: NOW, reason });
    expect(queue.retryLater).not.toHaveBeenCalled();
    expect(locks.releaseLock).toHaveBeenCalled();
    expect(summary).toMatchObject({ failed: 1, needsAttention: 1, stoppedEarly: false });
  });

  test.each([
    ["a timeout", timeout, "SITEMINDER_UNAVAILABLE", 0],
    ["a 503", () => unreadable(503), "SITEMINDER_UNAVAILABLE", 0],
    ["a 429", () => unreadable(429), "SITEMINDER_UNAVAILABLE", 0],
    ["an answer it cannot read", () => unreadable(200), "SITEMINDER_UNAVAILABLE", 0],
    ["an OTA processing exception", () => otaError(12), "SITEMINDER_UNAVAILABLE", 0],
    ["an OTA application error", () => otaError(13), "SITEMINDER_UNAVAILABLE", 0],
    ["a SOAP fault", soapFault, "SITEMINDER_LOGIN", 1],
    ["an OTA authentication error", () => otaError(4), "SITEMINDER_LOGIN", 1],
    ["an OTA authorization error", () => otaError(6), "SITEMINDER_LOGIN", 1],
  ])("keeps the rows for later and stops the run after %s", async (_label, error, reason, needsAttention) => {
    const { inventory, queue, worker } = setup({
      rowsByVilla: { "villa-1": [row("row-1")], "villa-2": [row("row-2")] },
      push: async () => { throw error(); },
    });

    const summary = await worker.run();

    expect(queue.retryLater).toHaveBeenCalledWith(["row-1"], { now: NOW, reason, nextAttemptAt: NOW + MINUTE });
    expect(queue.markFailed).not.toHaveBeenCalled();
    expect(inventory.pushAvailability).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ villas: 1, retryLater: 1, needsAttention, stoppedEarly: true });
  });

  test.each([
    [4, 8 * MINUTE, 0],
    [5, 16 * MINUTE, 1],
    [500, 60 * MINUTE, 1],
  ])("never gives up on a closed night: try %i waits %i ms more, with attention from the fifth", async (attemptCount, wait, needsAttention) => {
    const { queue, worker } = setup({ rowsByVilla: { "villa-1": [row("row-1", { attemptCount })] }, push: async () => { throw timeout(); } });

    const summary = await worker.run();

    expect(queue.retryLater).toHaveBeenCalledWith(["row-1"], expect.objectContaining({ nextAttemptAt: NOW + wait }));
    expect(queue.markFailed).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ needsAttention });
  });

  test("tries one villa again after an unexpected error and still handles the next one", async () => {
    const { queue, villas, worker } = setup({ rowsByVilla: { "villa-1": [row("row-1")], "villa-2": [row("row-2")] } });
    villas.read.mockRejectedValueOnce(new Error("database down"));

    const summary = await worker.run();

    expect(queue.retryLater).toHaveBeenCalledWith(["row-1"], { now: NOW, reason: "UNEXPECTED_ERROR", nextAttemptAt: NOW + MINUTE });
    expect(queue.markProcessed).toHaveBeenCalledWith(["row-2"], { now: NOW });
    expect(summary).toMatchObject({ retryLater: 1, sent: 1, needsAttention: 1, stoppedEarly: false });
  });

  test("goes on with the next villa when the mapping of one cannot be read", async () => {
    const { props, queue, worker } = setup({ rowsByVilla: { "villa-1": [row("row-1")], "villa-2": [row("row-2")] } });
    props.listActiveByDomitsPropertyId.mockRejectedValueOnce(new Error("database down"));

    const summary = await worker.run();

    expect(queue.markProcessed).toHaveBeenCalledWith(["row-2"], { now: NOW });
    expect(summary).toMatchObject({ errors: 1, sent: 1, needsAttention: 1 });
  });

  test("keeps the answer of a villa when its lock cannot be released, because the lock expires on its own", async () => {
    const { locks, logger, worker } = setup();
    locks.releaseLock.mockRejectedValue(new Error("database down"));

    await expect(worker.run()).resolves.toMatchObject({ sent: 1, needsAttention: 0 });
    expect(logger.error).toHaveBeenCalled();
  });

  test("stops starting villas after 40 seconds, so a run ends before the next one", async () => {
    const { clock, inventory, worker } = setup({
      rowsByVilla: { "villa-1": [row("row-1")], "villa-2": [row("row-2")] },
      push: async () => { clock.now += 41_000; },
    });

    const summary = await worker.run();

    expect(inventory.pushAvailability).toHaveBeenCalledTimes(1);
    expect(summary).toMatchObject({ villas: 1, sent: 1, stoppedEarly: true });
  });

  test("first gives back the rows of a crashed run, and cleans up old rows at the end", async () => {
    const { queue, worker } = setup();
    queue.recoverStale.mockResolvedValue([{ domitsPropertyId: "villa-8", attemptCount: 1 }, { domitsPropertyId: "villa-9", attemptCount: 4 }]);
    queue.cleanup.mockResolvedValue(7);

    const summary = await worker.run();

    expect(queue.recoverStale).toHaveBeenCalledWith({ now: NOW, staleMs: 5 * MINUTE, slowDownAfter: 5, slowDownMs: 60 * MINUTE });
    expect(queue.recoverStale.mock.invocationCallOrder[0]).toBeLessThan(queue.listDueProperties.mock.invocationCallOrder[0]);
    expect(queue.listDueProperties).toHaveBeenCalledWith({ now: NOW, limit: 25 });
    expect(summary).toMatchObject({ recovered: 2, cleaned: 7, needsAttention: 0 });
  });

  test("asks for attention, once per villa, when a villa keeps crashing its run", async () => {
    const { logger, queue, worker } = setup();
    queue.recoverStale.mockResolvedValue([
      { domitsPropertyId: "villa-8", attemptCount: 5 },
      { domitsPropertyId: "villa-8", attemptCount: 5 },
      { domitsPropertyId: "villa-9", attemptCount: 4 },
    ]);

    const summary = await worker.run();

    expect(summary).toMatchObject({ recovered: 3, sent: 1, needsAttention: 1 });
    expect(logger.error.mock.calls).toEqual([[JSON.stringify({ event: "SITEMINDER_AVAILABILITY_STUCK", domitsPropertyId: "villa-8" })]]);
  });

  test("logs the counts of a run", async () => {
    const { logger, worker } = setup();

    const summary = await worker.run();

    expect(logger.info).toHaveBeenCalledWith(JSON.stringify({ event: "SITEMINDER_AVAILABILITY_RUN", ...summary }));
  });

  test("logs what SiteMinder refused, so someone can find out why", async () => {
    const { logger, worker } = setup({ push: async () => { throw otaError(3); } });

    await worker.run();

    expect(JSON.parse(logger.warn.mock.calls[0][0])).toEqual({
      event: "SITEMINDER_AVAILABILITY_NOT_SENT",
      domitsPropertyId: "villa-1",
      reason: "SITEMINDER_REFUSED",
      error: "no",
    });
  });
});
