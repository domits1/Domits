const readMetadata = (metadata) => {
  if (typeof metadata !== "string") return metadata;
  try {
    return JSON.parse(metadata);
  } catch {
    return null;
  }
};

const CHANNEL_LABELS = new Map([
  ["WHATSAPP", "WhatsApp"],
  ["EMAIL", "Email"],
]);

const getChannel = (message) => readMetadata(message?.metadata)?.channel;

export const getMessageChannelLabel = (message) => CHANNEL_LABELS.get(getChannel(message)) ?? null;

const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const USABLE_WHATSAPP_STATUSES = new Set(["HEALTHY", "TOKEN_EXPIRING_SOON"]);

export const readWhatsAppConnection = (whatsAppAccounts) => {
  if (whatsAppAccounts.some(({ status }) => USABLE_WHATSAPP_STATUSES.has(status))) return true;
  return whatsAppAccounts.every(({ status }) => status === "RECONNECT_REQUIRED") ? false : null;
};

const getSentAt = (message) => Number(message.externalCreatedAt) || new Date(message.createdAt).getTime();

const cameInFromWhatsApp = (message) =>
  message?.direction === "INBOUND" && message.externalSenderType === "GUEST" && getChannel(message) === "WHATSAPP";

export const findDomitsOnlyReason = ({ messages, userId, isWhatsAppConnected, now }) => {
  const latestIncoming = messages.findLast((message) => (message.senderId || message.userId) !== userId);
  if (!cameInFromWhatsApp(latestIncoming)) return null;
  if (isWhatsAppConnected === false) return "DISCONNECTED";
  return now - getSentAt(latestIncoming) > WHATSAPP_REPLY_WINDOW_MS ? "TOO_OLD" : null;
};
