jest.mock("../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("../.shared/integrations/ORM/index.js").default;
const InboxChannelPreferenceRepository = require("./inboxChannelPreferenceRepository.js").default;

const createClient = (saved) => {
  const builder = {};
  ["insert", "into", "values", "orUpdate"].forEach((method) => {
    builder[method] = jest.fn(() => builder);
  });
  builder.execute = jest.fn(async () => ({}));
  const find = jest.fn(async () => saved);
  Database.getInstance.mockResolvedValue({
    createQueryBuilder: jest.fn(() => builder),
    getRepository: jest.fn(() => ({ find })),
  });
  return { builder, find };
};

describe("InboxChannelPreferenceRepository", () => {
  test("reads only the host's rows", async () => {
    const { find } = createClient([{ platform: "CHANNEX", enabled: false }]);

    await expect(new InboxChannelPreferenceRepository().listForHost("host-1")).resolves.toEqual([
      { platform: "CHANNEX", enabled: false },
    ]);
    expect(find).toHaveBeenCalledWith({ where: { host_id: "host-1" } });
  });

  test("upserts one row per host and platform, then reads them back", async () => {
    const { builder, find } = createClient([]);

    await new InboxChannelPreferenceRepository().saveForHost(
      "host-1",
      [
        { platform: "CHANNEX", enabled: false },
        { platform: "WHATSAPP", enabled: true },
      ],
      1790000000000
    );

    expect(builder.values).toHaveBeenCalledWith([
      { host_id: "host-1", platform: "CHANNEX", enabled: false, updated_at: 1790000000000 },
      { host_id: "host-1", platform: "WHATSAPP", enabled: true, updated_at: 1790000000000 },
    ]);
    expect(builder.orUpdate).toHaveBeenCalledWith(["enabled", "updated_at"], ["host_id", "platform"]);
    expect(find).toHaveBeenCalledWith({ where: { host_id: "host-1" } });
  });
});
