import { getMessagingPreferences, updateMessagingPreference } from "./messagingPreferencesService";
import { getIdToken } from "../../../../services/getAccessToken";

jest.mock("../../../../services/getAccessToken", () => ({ getIdToken: jest.fn() }));

const URL = "https://54s3llwby8.execute-api.eu-north-1.amazonaws.com/default/messaging-preferences";

const respond = (ok, payload, status = 200) =>
  jest.fn().mockResolvedValue({ ok, status, json: async () => payload });

describe("messagingPreferencesService", () => {
  beforeEach(() => {
    getIdToken.mockResolvedValue("id-token-1");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("reads the channels with the host's token", async () => {
    globalThis.fetch = respond(true, { channels: [] });

    await expect(getMessagingPreferences()).resolves.toEqual({ channels: [] });
    expect(globalThis.fetch).toHaveBeenCalledWith(URL, {
      method: "GET",
      headers: { "Content-Type": "application/json", Authorization: "Bearer id-token-1" },
    });
  });

  test("saves one channel", async () => {
    globalThis.fetch = respond(true, { channels: [] });

    await updateMessagingPreference("CHANNEX", false);

    expect(globalThis.fetch).toHaveBeenCalledWith(URL, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: "Bearer id-token-1" },
      body: JSON.stringify({ channels: [{ platform: "CHANNEX", enabled: false }] }),
    });
  });

  test("passes on the API's message when a request fails", async () => {
    globalThis.fetch = respond(false, { message: "Host access is required." }, 403);

    await expect(getMessagingPreferences()).rejects.toThrow("Host access is required.");
  });

  test("refuses to call the API without a token", async () => {
    getIdToken.mockResolvedValue("");
    globalThis.fetch = respond(true, {});

    await expect(getMessagingPreferences()).rejects.toThrow();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
