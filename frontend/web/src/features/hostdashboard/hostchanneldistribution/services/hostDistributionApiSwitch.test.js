jest.mock("../../hostintegrations/channexApi", () => ({ requestChannex: jest.fn() }));

const loadWithEnv = (value) => {
  const previous = process.env.REACT_APP_REAL_DISTRIBUTION;
  if (value === undefined) delete process.env.REACT_APP_REAL_DISTRIBUTION;
  else process.env.REACT_APP_REAL_DISTRIBUTION = value;
  let loaded;
  jest.isolateModules(() => {
    loaded = {
      api: require("./hostDistributionApi"),
      channex: require("../../hostintegrations/channexApi"),
    };
  });
  if (previous === undefined) delete process.env.REACT_APP_REAL_DISTRIBUTION;
  else process.env.REACT_APP_REAL_DISTRIBUTION = previous;
  return loaded;
};

describe("REACT_APP_REAL_DISTRIBUTION switch", () => {
  test('is off when the variable is unset or not exactly "true"', () => {
    expect(loadWithEnv(undefined).api.MOCK_HOST_DISTRIBUTION_ENABLED).toBe(false);
    expect(loadWithEnv("false").api.MOCK_HOST_DISTRIBUTION_ENABLED).toBe(false);
    expect(loadWithEnv("1").api.MOCK_HOST_DISTRIBUTION_ENABLED).toBe(false);
  });

  test('shows the cards and calls the real routes when the variable is "true"', async () => {
    const { api, channex } = loadWithEnv("true");
    channex.requestChannex.mockResolvedValue({ listings: [] });

    expect(api.MOCK_HOST_DISTRIBUTION_ENABLED).toBe(true);
    await api.getHostListings();
    expect(channex.requestChannex).toHaveBeenCalledWith("/integrations/channex/host/listings");
  });

  test('enableDistribution uses the real route when the variable is "true"', async () => {
    const { api, channex } = loadWithEnv("true");
    channex.requestChannex.mockResolvedValue({ status: "PROVISIONED" });

    await expect(api.enableDistribution({ propertyId: "p1" })).resolves.toEqual({ status: "PROVISIONED" });
    expect(channex.requestChannex).toHaveBeenCalledWith("/integrations/channex/host/listings/p1/distribution", {
      method: "POST",
      body: {},
    });
  });

  test("enableDistribution stays mock when the variable is unset", async () => {
    const { api, channex } = loadWithEnv(undefined);
    jest.spyOn(global, "setTimeout").mockImplementation((callback) => {
      callback();
      return 0;
    });

    await expect(api.enableDistribution({ propertyId: "mock-listing-not-turned-on" })).resolves.toEqual({
      status: "PROVISIONED",
    });
    expect(channex.requestChannex).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  test("disconnectChannel is available with the mock and with the real routes", () => {
    expect(loadWithEnv(undefined).api.DISCONNECT_AVAILABLE).toBe(true);
    expect(loadWithEnv("true").api.DISCONNECT_AVAILABLE).toBe(true);
  });

  test('disconnectChannel uses the real route when the variable is "true", and never the mock', async () => {
    const { api, channex } = loadWithEnv("true");
    channex.requestChannex.mockResolvedValue({ channel: { label: "DISCONNECTING" } });
    const timer = jest.spyOn(global, "setTimeout");

    await api.disconnectChannel({ propertyId: "mock-listing-live", channexChannelId: "mock-channel-BookingCom" });

    expect(channex.requestChannex).toHaveBeenCalledWith(
      "/integrations/channex/host/listings/mock-listing-live/channels/mock-channel-BookingCom/disconnect",
      { method: "POST" }
    );
    expect(timer).not.toHaveBeenCalled();
    timer.mockRestore();
  });

  test("disconnectChannel is the mock when the variable is unset, and never reaches the network", async () => {
    const { api, channex } = loadWithEnv(undefined);
    jest.spyOn(global, "setTimeout").mockImplementation((callback) => {
      callback();
      return 0;
    });

    const answer = await api.disconnectChannel({
      propertyId: "mock-listing-live",
      channexChannelId: "mock-channel-BookingCom",
    });

    expect(answer.channel.label).toBe("DISCONNECTING");
    expect(channex.requestChannex).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  describe("chooseDisconnectChannel", () => {
    const target = { propertyId: "mock-listing-live", channexChannelId: "mock-channel-BookingCom" };

    test("available and real calls the real route", async () => {
      const { api, channex } = loadWithEnv("true");
      channex.requestChannex.mockResolvedValue({ channel: { label: "DISCONNECTING" } });

      await api.chooseDisconnectChannel({ available: true, useReal: true })(target);

      expect(channex.requestChannex).toHaveBeenCalledWith(
        "/integrations/channex/host/listings/mock-listing-live/channels/mock-channel-BookingCom/disconnect",
        { method: "POST" }
      );
    });

    test("available and not real calls the mock, never the network", async () => {
      const { api, channex } = loadWithEnv(undefined);
      jest.spyOn(global, "setTimeout").mockImplementation((callback) => {
        callback();
        return 0;
      });

      await api.chooseDisconnectChannel({ available: true, useReal: false })(target);

      expect(channex.requestChannex).not.toHaveBeenCalled();
      jest.restoreAllMocks();
    });

    test.each([true, false])(
      "not available rejects whether real is %s, and never calls the network",
      async (useReal) => {
        const { api, channex } = loadWithEnv("true");

        await expect(api.chooseDisconnectChannel({ available: false, useReal })(target)).rejects.toThrow(
          "Turning off isn't available yet."
        );
        expect(channex.requestChannex).not.toHaveBeenCalled();
      }
    );
  });
});
