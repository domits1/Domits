import { describe, expect, it, jest } from "@jest/globals";

const mockTransactionManager = { query: jest.fn().mockResolvedValue([]) };
const mockClient = {
  options: { schema: "main" },
  transaction: jest.fn(async (work) => work(mockTransactionManager)),
};

jest.mock("database", () => ({
  __esModule: true,
  default: { getInstance: jest.fn(async () => mockClient) },
}));

const { PropertyCalendarOverrideRepository } = require("../../functions/PropertyHandler/data/repository/propertyCalendarOverrideRepository.js");
const AriChangeFanout = require("../../functions/.shared/channelManagement/services/ariChangeFanout.js").default;
const SiteMinderAriOutboxWriter = require("../../functions/.shared/channelManagement/services/siteMinderAriOutboxWriter.js").default;

const channexChange = {
  domitsPropertyId: "property-1",
  changeTypes: ["availability"],
  dateFrom: "2026-10-05",
  dateTo: "2026-10-05",
  source: "CALENDAR",
};

const buildRepository = () => {
  const ariChangeFanout = { enqueueAriChange: jest.fn().mockResolvedValue(true) };
  const repository = new PropertyCalendarOverrideRepository(null, { ariChangeFanout });
  repository.getOverridesByPropertyId = jest.fn().mockResolvedValue([]);
  return { repository, ariChangeFanout };
};

describe("PropertyCalendarOverrideRepository outbox row", () => {
  beforeEach(() => jest.clearAllMocks());

  it("writes the Channex outbox row in the same transaction as the overrides", async () => {
    const { repository, ariChangeFanout } = buildRepository();

    const laterRun = { ...channexChange, dateFrom: "2026-10-20", dateTo: "2026-10-20" };
    await repository.upsertOverridesByPropertyId(
      "property-1",
      [{ date: 20261005, isAvailable: false }],
      {},
      [channexChange, laterRun]
    );

    expect(mockTransactionManager.query).toHaveBeenCalled();
    expect(ariChangeFanout.enqueueAriChange).toHaveBeenCalledWith(mockTransactionManager, channexChange);
    expect(ariChangeFanout.enqueueAriChange).toHaveBeenCalledWith(mockTransactionManager, laterRun);
  });

  it("writes no outbox row when the save changes nothing Channex cares about", async () => {
    const { repository, ariChangeFanout } = buildRepository();

    await repository.upsertOverridesByPropertyId("property-1", [{ date: 20261005, priceLabsIgnored: true }], {}, []);

    expect(ariChangeFanout.enqueueAriChange).not.toHaveBeenCalled();
  });

  describe("with SITEMINDER_AVAILABILITY_ENABLED on, when the SiteMinder writer fails", () => {
    const roomTypeQuery = (getCount) => ({
      innerJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getCount,
    });

    it.each([
      [
        "the room type read fails",
        () => jest.fn().mockRejectedValue(new Error("room type read failed")),
        () => jest.fn(),
        "room type read failed",
      ],
      [
        "the siteminder_ari_outbox table is missing",
        () => jest.fn().mockResolvedValue(1),
        () => jest.fn().mockRejectedValue(new Error('relation "main.siteminder_ari_outbox" does not exist')),
        'relation "main.siteminder_ari_outbox" does not exist',
      ],
    ])("rolls back the whole calendar save, the Channex row included, when %s", async (_label, buildGetCount, buildInsert, message) => {
      const transactionManager = {
        query: jest.fn().mockResolvedValue([]),
        getRepository: jest.fn(() => ({ createQueryBuilder: jest.fn(() => roomTypeQuery(buildGetCount())) })),
      };
      const transactionOutcomes = [];
      mockClient.transaction.mockImplementationOnce(async (work) => {
        try {
          return await work(transactionManager);
        } catch (error) {
          transactionOutcomes.push("rolled back");
          throw error;
        }
      });
      const channexWriter = { enqueueChannexAriChange: jest.fn().mockResolvedValue(true) };
      const siteMinderWriter = new SiteMinderAriOutboxWriter({
        outbox: { insert: buildInsert() },
        now: () => Date.UTC(2026, 9, 1, 12),
        isEnabled: () => true,
      });
      const repository = new PropertyCalendarOverrideRepository(null, {
        ariChangeFanout: new AriChangeFanout({ channexWriter, siteMinderWriter }),
      });
      repository.getOverridesByPropertyId = jest.fn().mockResolvedValue([]);

      await expect(
        repository.upsertOverridesByPropertyId("property-1", [{ date: 20261005, isAvailable: false }], {}, [channexChange])
      ).rejects.toThrow(message);

      expect(transactionManager.query).toHaveBeenCalled();
      expect(channexWriter.enqueueChannexAriChange).toHaveBeenCalledWith(transactionManager, channexChange);
      expect(transactionOutcomes).toEqual(["rolled back"]);
      expect(repository.getOverridesByPropertyId).not.toHaveBeenCalled();
    });
  });

  it("runs the whole save again when DSQL reports a commit conflict", async () => {
    const { repository } = buildRepository();
    mockClient.transaction
      .mockRejectedValueOnce(Object.assign(new Error("conflict"), { code: "40001" }))
      .mockImplementationOnce(async (work) => work(mockTransactionManager));

    await repository.upsertOverridesByPropertyId("property-1", [{ date: 20261005, isAvailable: false }], {}, [
      channexChange,
    ]);

    expect(mockClient.transaction).toHaveBeenCalledTimes(2);
  });
});
