jest.mock("../../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

import Database from "../../.shared/integrations/ORM/index.js";
import ChannelIntegrationChannelRepository from "../../.shared/channelManagement/repositories/channelIntegrationChannelRepository.js";

const setup = ({ found = null, affected = 0, many = [] } = {}) => {
  const read = {
    where: jest.fn(() => read),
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

// One row per Channex channel a host disconnects (design note D5 and D7, #506).
describe("ChannelIntegrationChannelRepository", () => {
  test("finds the row of a Channex channel", async () => {
    const { repository, read } = setup({ found: { id: "row-1", status: "DISCONNECTING" } });

    await expect(repository.findByChannexChannelId("c1")).resolves.toEqual({ id: "row-1", status: "DISCONNECTING" });
    expect(read.where).toHaveBeenCalledWith("c.channexChannelId = :id", { id: "c1" });
  });

  test("returns null when the channel has no row", async () => {
    setup({ found: undefined });

    await expect(new ChannelIntegrationChannelRepository().findByChannexChannelId("c1")).resolves.toBeNull();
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
      createdAt: 1000,
      updatedAt: 1000,
    });
  });

  // The unique index allows one row per channel, so a channel switched off before is reused, not duplicated.
  test("a channel with an earlier row is set back to DISCONNECTING instead of inserted again", async () => {
    const { repository, write } = setup({ affected: 1 });

    await repository.startDisconnect(request);

    expect(write.set).toHaveBeenCalledWith({
      integrationPropertyId: "mapping-1",
      domitsPropertyId: "listing-1",
      hostId: "host-1",
      otaCode: "BookingCom",
      status: "DISCONNECTING",
      lastErrorCode: null,
      disconnectRequestedAt: null,
      updatedAt: 1000,
    });
    expect(write.where).toHaveBeenCalledWith('"channexChannelId" = :id', { id: "c1" });
    expect(write.insert).not.toHaveBeenCalled();
  });
});
