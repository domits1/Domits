import { EntitySchema } from "typeorm";

const bigintNumber = {
  type: "bigint",
  transformer: {
    from: (value) => (value === null || value === undefined ? value : Number(value)),
    to: (value) => value,
  },
};

// One row per listing on a Channex channel (design note D5 and D7, #506); an Airbnb channel carries several
// listings. Channex stays the source of truth for whether a channel is active; this row only adds what Channex does
// not know: ACTIVE once the channel was seen connected (so a switch-off in Channex itself can be noticed),
// DISCONNECTING while Domits takes the listing off, then DISCONNECTED, or ERROR when the switch-off keeps failing.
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
    attemptCount: { type: "integer", nullable: false, default: 0 },
    createdAt: { ...bigintNumber, nullable: false },
    updatedAt: { ...bigintNumber, nullable: false },
  },
});
