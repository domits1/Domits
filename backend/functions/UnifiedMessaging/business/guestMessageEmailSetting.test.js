import { CommunicationPreferencesService } from "../../communication-preferences/business/service/service.js";
import { isGuestMessageEmailOn, isUnansweredMessageEmailOn } from "./guestMessageEmailSetting.js";

jest.mock("../../communication-preferences/data/repository.js", () => ({
  CommunicationPreferencesRepository: jest.fn(),
}));
jest.mock("../../communication-preferences/data/hostNotificationPreferencesRepository.js", () => ({
  HostNotificationPreferencesRepository: jest.fn(),
}));

describe.each([
  ["manager_new_guest_message", isGuestMessageEmailOn],
  ["manager_unanswered_message", isUnansweredMessageEmailOn],
])("the %s email setting", (eventKey, isEmailOn) => {
  const matrix = (value) => ({ preferences: JSON.stringify({ [eventKey]: value }) });

  const settingsPageValue = async ({ matrixRow, channelRow }) => {
    const service = new CommunicationPreferencesService({
      repository: { findByUserIdAndPersona: async () => channelRow },
      hostNotificationRepository: { findByUserId: async () => matrixRow },
    });
    return (await service.getHostNotificationPreferences("host-1"))[eventKey].email;
  };

  describe("is read like the settings page", () => {
    test.each([
      ["nothing is saved", { matrixRow: null, channelRow: null }, true],
      ["the event is on", { matrixRow: matrix({ inApp: true, email: true, sms: false }), channelRow: null }, true],
      ["the event is off", { matrixRow: matrix({ inApp: true, email: false, sms: false }), channelRow: null }, false],
      ["the event is missing from the saved choices", { matrixRow: { preferences: "{}" }, channelRow: null }, true],
      ["the saved choices are empty", { matrixRow: { preferences: "" }, channelRow: null }, true],
      ["the event was saved as false", { matrixRow: matrix(false), channelRow: null }, false],
      ["the event was saved as true", { matrixRow: matrix(true), channelRow: null }, true],
      ["email is not a boolean", { matrixRow: matrix({ email: "no" }), channelRow: null }, true],
      ["only the older setting is off", { matrixRow: null, channelRow: { messages_email: false } }, false],
      ["only the older setting is on", { matrixRow: null, channelRow: { messages_email: true } }, true],
      [
        "the event is on and the older setting is off",
        { matrixRow: matrix(true), channelRow: { messages_email: false } },
        true,
      ],
    ])("agrees with the settings page when %s", async (_label, saved, expected) => {
      expect(isEmailOn(saved)).toBe(expected);
      await expect(settingsPageValue(saved)).resolves.toBe(expected);
    });

    test("throws on saved choices that cannot be read, so no email is sent against the host's wish", () => {
      expect(() => isEmailOn({ matrixRow: { preferences: "{" }, channelRow: null })).toThrow();
    });
  });
});
