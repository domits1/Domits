import { EntitySchema } from "typeorm";

const bigintNumber = {
  type: "bigint",
  transformer: {
    from: (value) => (value === null || value === undefined ? value : Number(value)),
    to: (value) => value,
  },
};

// One row per Channex channel a host disconnects (design note D5 and D7, #506). Channex stays the source of
// truth for whether a channel is active; this row only adds what Channex does not know: DISCONNECTING while the
// listing is closed on that OTA, then DISCONNECTED, or ERROR when the disconnect keeps failing.
export const ChannelIntegrationChannel = new EntitySchema({
  name: "ChannelIntegrationChannel",
  tableName: "channel_integration_channel",
  columns: {
    id: { primary: true, type: "varchar", generated: false, nullable: false },
    integrationPropertyId: { type: "varchar", nullable: false },
    domitsPropertyId: { type: "varchar", nullable: false },
    hostId: { type: "varchar", nullable: false },
    channexChannelId: { type: "varchar", nullable: false },
    otaCode: { type: "varchar", nullable: false },
    status: { type: "varchar", nullable: false },
    lastErrorCode: { type: "text", nullable: true },
    disconnectRequestedAt: { ...bigintNumber, nullable: true },
    // Channex calls of the running disconnect tried so far; the worker gives up with ERROR after 8.
    attemptCount: { type: "integer", nullable: false, default: 0 },
    createdAt: { ...bigintNumber, nullable: false },
    updatedAt: { ...bigintNumber, nullable: false },
  },
});
