import { describe, expect, jest, test } from "@jest/globals";

jest.mock("../../functions/.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("../../functions/.shared/integrations/ORM/index.js").default;
const IntegrationRoomTypeRepository = require("../../functions/.shared/integrations/repositories/integrationRoomTypeRepository.js").default;

const ROOM_TYPE = {
  integrationAccountId: "sm-account",
  domitsPropertyId: "villa-1",
  externalPropertyId: "HOTEL-1",
  externalRoomTypeId: "ROOM-1",
  status: "ACTIVE",
};

const fakeConnection = () => {
  const execute = jest.fn(async () => ({}));
  const read = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), getOne: jest.fn(async () => null) };
  const write = { insert: jest.fn().mockReturnThis(), into: jest.fn().mockReturnThis(), values: jest.fn().mockReturnThis(), execute };
  return {
    execute,
    getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => read) })),
    createQueryBuilder: jest.fn(() => write),
  };
};

describe("IntegrationRoomTypeRepository.upsert", () => {
  test("writes through the transaction it is given, so a link and what depends on it land together", async () => {
    const manager = fakeConnection();

    await new IntegrationRoomTypeRepository().upsert(ROOM_TYPE, { manager });

    expect(manager.execute).toHaveBeenCalledTimes(1);
    expect(Database.getInstance).not.toHaveBeenCalled();
  });

  test("opens its own connection when it is given no transaction", async () => {
    const client = fakeConnection();
    Database.getInstance.mockResolvedValue(client);

    await new IntegrationRoomTypeRepository().upsert(ROOM_TYPE);

    expect(client.execute).toHaveBeenCalledTimes(1);
  });
});
