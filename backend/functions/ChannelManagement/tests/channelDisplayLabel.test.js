import { CHANNEL_LABEL, channelDisplayLabel } from "../../.shared/channelManagement/utils/channelDisplayLabel.js";

// Design note D7 (#506): what the host sees per OTA. Channex says whether the channel is active;
// the outbox says whether Domits still has changes waiting for the listing. "Disconnecting…" and
// "Needs attention" need Domits' own channel row, which comes with disconnect (D5).
describe("channelDisplayLabel", () => {
  test.each([
    [{ isActive: true, pendingOutbox: true }, CHANNEL_LABEL.SYNCING],
    [{ isActive: true, pendingOutbox: false }, CHANNEL_LABEL.LIVE],
    [{ isActive: false, pendingOutbox: false }, CHANNEL_LABEL.DISCONNECTED],
    // An inactive channel sells nothing, whatever Domits still has to send.
    [{ isActive: false, pendingOutbox: true }, CHANNEL_LABEL.DISCONNECTED],
  ])("%p is %p", (input, label) => {
    expect(channelDisplayLabel(input)).toBe(label);
  });

  // Unknown is never shown as Live: when Channex did not answer, the host must not think the OTA sells.
  test.each([[{}], [{ isActive: null, pendingOutbox: false }], [{ isActive: "yes", pendingOutbox: false }]])(
    "an unknown channel state %p is UNKNOWN",
    (input) => {
      expect(channelDisplayLabel(input)).toBe(CHANNEL_LABEL.UNKNOWN);
    }
  );

  // Domits' own row (D5) wins while a disconnect runs or failed: Channex still says active until the
  // worker deactivates, and the host must not see "Live" for a channel they just switched off.
  test.each([
    [{ rowStatus: "DISCONNECTING", isActive: true, pendingOutbox: true }, CHANNEL_LABEL.DISCONNECTING],
    [{ rowStatus: "DISCONNECTING", isActive: false, pendingOutbox: false }, CHANNEL_LABEL.DISCONNECTING],
    [{ rowStatus: "DISCONNECTING", isActive: null, pendingOutbox: false }, CHANNEL_LABEL.DISCONNECTING],
    [{ rowStatus: "ERROR", isActive: true, pendingOutbox: false }, CHANNEL_LABEL.NEEDS_ATTENTION],
    [{ rowStatus: "ERROR", isActive: false, pendingOutbox: false }, CHANNEL_LABEL.NEEDS_ATTENTION],
  ])("a channel with row %p is %p", (input, label) => {
    expect(channelDisplayLabel(input)).toBe(label);
  });

  // A finished disconnect leaves the row behind; when the host connects that channel again in the
  // Channex screen, Channex is the truth again.
  test.each([
    [{ rowStatus: "DISCONNECTED", isActive: true, pendingOutbox: false }, CHANNEL_LABEL.LIVE],
    [{ rowStatus: "DISCONNECTED", isActive: false, pendingOutbox: false }, CHANNEL_LABEL.DISCONNECTED],
  ])("a channel with an old disconnect row %p is %p", (input, label) => {
    expect(channelDisplayLabel(input)).toBe(label);
  });

  test("the labels are the ones the frontend contract names", () => {
    expect(Object.values(CHANNEL_LABEL).sort()).toEqual([
      "DISCONNECTED",
      "DISCONNECTING",
      "LIVE",
      "NEEDS_ATTENTION",
      "SYNCING",
      "UNKNOWN",
    ]);
  });
});
