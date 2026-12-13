jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import Database from "../../.shared/integrations/ORM/index.js";
import ChannelIntegrationChannelRepository from "../../.shared/channelManagement/repositories/channelIntegrationChannelRepository.js";

const setup = ({ found = null, affected = 0, many = [] } = {}) => {
  const read = {
    where: jest.fn(() => read),
    andWhere: jest.fn(() => read),
    orderBy: jest.fn(() => read),
    take: jest.fn(() => read),
    getOne: jest.fn().mockResolvedValue(found),
    getMany: jest.fn().mockResolvedValue(many),
  };
  const write = {
    insert: jest.fn(() => write),
    into: jest.fn(() => write),
    values: jest.fn(() => write),
    update: jest.fn(() => write),
    set: jest.fn(() => write),
    where: jest.fn(() => write),
    andWhere: jest.fn(() => write),
    execute: jest.fn(async () => ({ affected })),
  };
  Database.getInstance.mockResolvedValue({
    getRepository: () => ({ createQueryBuilder: () => read }),
    createQueryBuilder: () => write,
  });
  return { repository: new ChannelIntegrationChannelRepository(), read, write };
};

const request = {
  channexChannelId: "c1",
  otaCode: "BookingCom",
  integrationPropertyId: "mapping-1",
  domitsPropertyId: "listing-1",
  hostId: "host-1",
  now: 1000,
};

// One row per listing on a Channex channel a host switches off (design note D5 and D7, #506).
describe("ChannelIntegrationChannelRepository", () => {
  test("finds the row of one listing on a Channex channel", async () => {
    const { repository, read } = setup({ found: { id: "row-1", status: "DISCONNECTING" } });

    await expect(repository.findByChannelAndListing("c1", "listing-1")).resolves.toEqual({
      id: "row-1",
      status: "DISCONNECTING",
    });
    expect(read.where).toHaveBeenCalledWith("c.channexChannelId = :id", { id: "c1" });
    expect(read.andWhere).toHaveBeenCalledWith("c.domitsPropertyId = :d", { d: "listing-1" });
  });

  test("returns null when the listing has no row on that channel", async () => {
    setup({ found: undefined });

    await expect(
      new ChannelIntegrationChannelRepository().findByChannelAndListing("c1", "listing-1")
    ).resolves.toBeNull();
  });

  // The Distribution tab reads one listing's rows to show "Disconnecting…" and "Needs attention" (D7).
  test("lists the rows of a listing", async () => {
    const { repository, read } = setup({ many: [{ id: "row-1" }] });

    await expect(repository.listByDomitsPropertyId("listing-1")).resolves.toEqual([{ id: "row-1" }]);
    expect(read.where).toHaveBeenCalledWith("c.domitsPropertyId = :d", { d: "listing-1" });
  });

  // disconnectRequestedAt stays empty: the worker sets it when availability 0 has been sent, and counts the wait from there.
  test("a first disconnect inserts a DISCONNECTING row", async () => {
    const { repository, write } = setup({ affected: 0 });

    await repository.startDisconnect(request);

    expect(write.values).toHaveBeenCalledWith({
      id: expect.any(String),
      integrationPropertyId: "mapping-1",
      domitsPropertyId: "listing-1",
      hostId: "host-1",
      channexChannelId: "c1",
      otaCode: "BookingCom",
      status: "DISCONNECTING",
      lastErrorCode: null,
      disconnectRequestedAt: null,
      attemptCount: 0,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  // An Airbnb channel carries several listings: switching one off must not touch another listing's row.
  test("an earlier row of the same listing on that channel is set back to DISCONNECTING instead of inserted again", async () => {
    const { repository, write } = setup({ affected: 1 });

    await repository.startDisconnect(request);

    expect(write.set).toHaveBeenCalledWith({
      integrationPropertyId: "mapping-1",
      hostId: "host-1",
      otaCode: "BookingCom",
      status: "DISCONNECTING",
      lastErrorCode: null,
      disconnectRequestedAt: null,
      attemptCount: 0,
      updatedAt: 1000,
    });
    expect(write.where).toHaveBeenCalledWith('"channexChannelId" = :id', { id: "c1" });
    expect(write.andWhere).toHaveBeenCalledWith('"domitsPropertyId" = :d', { d: "listing-1" });
    expect(write.insert).not.toHaveBeenCalled();
  });

  // A running switch-off already sent availability 0; starting it again would lose that step's progress.
  // The insert that follows is then refused by the unique index, and the route reads the row again.
  test("a row that is still DISCONNECTING is left alone", async () => {
    const { repository, write } = setup({ affected: 0 });

    await repository.startDisconnect(request);

    expect(write.andWhere).toHaveBeenCalledWith("status <> :status", { status: "DISCONNECTING" });
  });
});

// The disconnect worker's steps (D5). Each write only touches a row that is still DISCONNECTING, so a
// disconnect that finished or failed in the meantime is never moved back.
describe("ChannelIntegrationChannelRepository, worker steps", () => {
  test("lists the oldest DISCONNECTING rows first, capped per run", async () => {
    const { repository, read } = setup({ many: [{ id: "row-1" }] });

    await expect(repository.listDisconnecting(10)).resolves.toEqual([{ id: "row-1" }]);
    expect(read.where).toHaveBeenCalledWith("c.status = :status", { status: "DISCONNECTING" });
    expect(read.orderBy).toHaveBeenCalledWith("c.updatedAt", "ASC");
    expect(read.take).toHaveBeenCalledWith(10);
  });

  // The wait counts from the close, and the next step gets its own attempts.
  test("markClosed sets the moment the close was sent and starts the attempts again", async () => {
    const { repository, write } = setup({ affected: 1 });

    await expect(repository.markClosed("row-1", 2000)).resolves.toBe(true);
    expect(write.set).toHaveBeenCalledWith({
      disconnectRequestedAt: 2000,
      attemptCount: 0,
      lastErrorCode: null,
      updatedAt: 2000,
    });
  });

  test("recordRetry counts one more attempt and keeps the reason", async () => {
    const { repository, write } = setup({ affected: 1 });

    await repository.recordRetry("row-1", "CHANNEX_CHANNEL_UPDATE_503", 2000);

    const [change] = write.set.mock.calls[0];
    expect(change).toMatchObject({ lastErrorCode: "CHANNEX_CHANNEL_UPDATE_503", updatedAt: 2000 });
    expect(change.attemptCount()).toBe('"attemptCount" + 1');
  });

  test("markDisconnected and markError end the disconnect", async () => {
    const { repository, write } = setup({ affected: 1 });

    await repository.markDisconnected("row-1", 3000);
    expect(write.set).toHaveBeenLastCalledWith({ status: "DISCONNECTED", lastErrorCode: null, updatedAt: 3000 });

    await repository.markError("row-1", "CHANNEX_CHANNEL_MAPPING_LOST", 3000);
    expect(write.set).toHaveBeenLastCalledWith({
      status: "ERROR",
      lastErrorCode: "CHANNEX_CHANNEL_MAPPING_LOST",
      updatedAt: 3000,
    });
  });

  test.each([
    ["markClosed", (repository) => repository.markClosed("row-1", 1)],
    ["recordRetry", (repository) => repository.recordRetry("row-1", "X", 1)],
    ["markDisconnected", (repository) => repository.markDisconnected("row-1", 1)],
    ["markError", (repository) => repository.markError("row-1", "X", 1)],
  ])("%s only touches that row while it is DISCONNECTING", async (_name, call) => {
    const { repository, write } = setup({ affected: 0 });

    await expect(call(repository)).resolves.toBe(false);
    expect(write.where).toHaveBeenCalledWith("id = :id", { id: "row-1" });
    expect(write.andWhere).toHaveBeenCalledWith("status = :status", { status: "DISCONNECTING" });
  });
});

// Outside-disconnect detection (D7): an ACTIVE row remembers that a channel was connected, so a channel that
// Channex later reports inactive without a Domits switch-off was switched off in Channex itself.
describe("ChannelIntegrationChannelRepository, connected channels", () => {
  test("rememberConnected saves an ACTIVE row for the listing on that channel", async () => {
    const { repository, write } = setup();

    await repository.rememberConnected(request);

    expect(write.values).toHaveBeenCalledWith({
      id: expect.any(String),
      integrationPropertyId: "mapping-1",
      domitsPropertyId: "listing-1",
      hostId: "host-1",
      channexChannelId: "c1",
      otaCode: "BookingCom",
      status: "ACTIVE",
      lastErrorCode: null,
      disconnectRequestedAt: null,
      attemptCount: 0,
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  // Two loads of the tab at once both try to save the row; the loser's refusal means it is already remembered.
  test.each([
    ["a duplicate key", { code: "23505" }],
    ["a DSQL commit conflict", { driverError: { code: "40001" } }],
  ])("rememberConnected treats %s as already remembered", async (_name, error) => {
    const { repository, write } = setup();
    write.execute.mockRejectedValue(error);

    await expect(repository.rememberConnected(request)).resolves.toBe(false);
  });

  test("rememberConnected does not hide a real database failure", async () => {
    const { repository, write } = setup();
    write.execute.mockRejectedValue(new Error("database unreachable"));

    await expect(repository.rememberConnected(request)).rejects.toThrow("database unreachable");
  });

  // A refused booking import is kept on the row, so the team can find the channels to re-run by hand.
  test("rememberConnected keeps the reason a booking import was refused", async () => {
    const { repository, write } = setup();

    await repository.rememberConnected({ ...request, lastErrorCode: "CHANNEX_IMPORT_REFUSED" });

    expect(write.values).toHaveBeenCalledWith(
      expect.objectContaining({ status: "ACTIVE", lastErrorCode: "CHANNEX_IMPORT_REFUSED" })
    );
  });

  test("markReconnected keeps the reason a booking import was refused", async () => {
    const { repository, write } = setup({ affected: 1 });

    await repository.markReconnected("row-1", 2000, "CHANNEX_IMPORT_REFUSED");

    expect(write.set).toHaveBeenCalledWith(
      expect.objectContaining({ status: "ACTIVE", lastErrorCode: "CHANNEX_IMPORT_REFUSED" })
    );
  });

  // The host connected the channel again in the Channex screen after a switch-off.
  test("markReconnected sets a DISCONNECTED row back to ACTIVE and only that", async () => {
    const { repository, write } = setup({ affected: 1 });

    await expect(repository.markReconnected("row-1", 2000)).resolves.toBe(true);
    expect(write.set).toHaveBeenCalledWith({
      status: "ACTIVE",
      lastErrorCode: null,
      disconnectRequestedAt: null,
      attemptCount: 0,
      updatedAt: 2000,
    });
    expect(write.where).toHaveBeenCalledWith("id = :id", { id: "row-1" });
    expect(write.andWhere).toHaveBeenCalledWith("status = :status", { status: "DISCONNECTED" });
  });
});

// The host switched off a channel that was already off in Channex: the row is closed. Only a connected or failed row
// moves; a running switch-off is the worker's.
describe("ChannelIntegrationChannelRepository.acknowledgeDisconnected", () => {
  test("closes an ACTIVE or ERROR row as DISCONNECTED", async () => {
    const { repository, write } = setup({ affected: 1 });

    await expect(repository.acknowledgeDisconnected("row-1", 3000)).resolves.toBe(true);
    expect(write.set).toHaveBeenCalledWith({ status: "DISCONNECTED", lastErrorCode: null, updatedAt: 3000 });
    expect(write.where).toHaveBeenCalledWith("id = :id", { id: "row-1" });
    expect(write.andWhere).toHaveBeenCalledWith("status IN (:...statuses)", { statuses: ["ACTIVE", "ERROR"] });
  });
});
