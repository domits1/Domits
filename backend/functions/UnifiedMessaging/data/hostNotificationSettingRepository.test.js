jest.mock("../.shared/integrations/ORM/index.js", () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const Database = require("../.shared/integrations/ORM/index.js").default;
const HostNotificationSettingRepository = require("./hostNotificationSettingRepository.js").default;

const createFind = (rows) => {
  const findOne = jest.fn(async (entity) => rows[entity] ?? null);
  Database.getInstance.mockResolvedValue({
    getRepository: (entity) => ({ findOne: (options) => findOne(entity.options.name, options) }),
  });
  return findOne;
};

describe("HostNotificationSettingRepository", () => {
  test("reads the event choices of the host", async () => {
    const findOne = createFind({ Host_Notification_Preferences: { preferences: "{}" } });

    await expect(new HostNotificationSettingRepository().findForHost("host-1")).resolves.toEqual({
      matrixRow: { preferences: "{}" },
      channelRow: null,
    });
    expect(findOne).toHaveBeenCalledTimes(1);
    expect(findOne).toHaveBeenCalledWith("Host_Notification_Preferences", { where: { user_id: "host-1" } });
  });

  test("reads the older host setting only when there are no event choices", async () => {
    const findOne = createFind({ Communication_Preferences: { messages_email: false } });

    await expect(new HostNotificationSettingRepository().findForHost("host-1")).resolves.toEqual({
      matrixRow: null,
      channelRow: { messages_email: false },
    });
    expect(findOne).toHaveBeenLastCalledWith("Communication_Preferences", {
      where: { user_id: "host-1", persona: "HOST" },
    });
  });
});
