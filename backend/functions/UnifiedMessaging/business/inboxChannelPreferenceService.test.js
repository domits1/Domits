import InboxChannelPreferenceService from "./inboxChannelPreferenceService.js";

const host = { userId: "host-1", isHost: true };
const guest = { userId: "guest-1", isHost: false };

const createService = (saved = []) => {
  const repository = {
    listForHost: jest.fn(async () => saved),
    saveForHost: jest.fn(async (_hostId, choices) => choices),
  };
  return { service: new InboxChannelPreferenceService({ repository }), repository };
};

const channel = (platform, enabled, locked = false) => ({ platform, enabled, locked });
const bookingChannels = (enabled) =>
  ["BOOKING_COM", "AIRBNB", "VRBO", "EXPEDIA"].map((platform) => channel(platform, enabled));

describe("InboxChannelPreferenceService", () => {
  test("shows every channel when the host saved nothing", async () => {
    const { service, repository } = createService();

    await expect(service.get(host)).resolves.toEqual({
      channels: [
        channel("DOMITS", true, true),
        channel("CHANNEX", true),
        ...bookingChannels(true),
        channel("WHATSAPP", true),
      ],
    });
    expect(repository.listForHost).toHaveBeenCalledWith("host-1");
  });

  test("hides a channel the host switched off", async () => {
    const { service } = createService([{ platform: "WHATSAPP", enabled: false }]);

    const { channels } = await service.get(host);

    expect(channels).toContainEqual(channel("WHATSAPP", false));
    expect(channels).toContainEqual(channel("CHANNEX", true));
  });

  test("saves the host's choices in upper case and returns every channel", async () => {
    const { service, repository } = createService();

    const result = await service.update(host, { channels: [{ platform: "channex", enabled: false }] });

    expect(repository.saveForHost).toHaveBeenCalledWith("host-1", [{ platform: "CHANNEX", enabled: false }]);
    expect(result.channels).toEqual([
      channel("DOMITS", true, true),
      channel("CHANNEX", false),
      ...bookingChannels(false),
      channel("WHATSAPP", true),
    ]);
  });

  test("saves one booking platform and leaves the others on", async () => {
    const { service, repository } = createService();

    const { channels } = await service.update(host, { channels: [{ platform: "BOOKING_COM", enabled: false }] });

    expect(repository.saveForHost).toHaveBeenCalledWith("host-1", [{ platform: "BOOKING_COM", enabled: false }]);
    expect(channels.filter(({ enabled }) => !enabled)).toEqual([channel("BOOKING_COM", false)]);
  });

  test.each([
    ["no body", undefined],
    ["an empty list", { channels: [] }],
    ["an unknown channel", { channels: [{ platform: "FAX", enabled: false }] }],
    ["Domits Direct", { channels: [{ platform: "DOMITS", enabled: false }] }],
    ["a non-boolean enabled", { channels: [{ platform: "CHANNEX", enabled: "no" }] }],
    [
      "a repeated channel",
      {
        channels: [
          { platform: "CHANNEX", enabled: false },
          { platform: "channex", enabled: true },
        ],
      },
    ],
  ])("rejects %s with 400 and saves nothing", async (_label, body) => {
    const { service, repository } = createService();

    await expect(service.update(host, body)).rejects.toMatchObject({ statusCode: 400 });
    expect(repository.saveForHost).not.toHaveBeenCalled();
  });

  test("allows only hosts to read or save", async () => {
    const { service, repository } = createService();

    await expect(service.get(guest)).rejects.toMatchObject({ statusCode: 403 });
    await expect(service.update(guest, { channels: [{ platform: "CHANNEX", enabled: false }] })).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(repository.listForHost).not.toHaveBeenCalled();
    expect(repository.saveForHost).not.toHaveBeenCalled();
  });
});
