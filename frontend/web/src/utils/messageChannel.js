const readMetadata = (metadata) => {
  if (typeof metadata !== "string") return metadata;
  try {
    return JSON.parse(metadata);
  } catch {
    return null;
  }
};

export const isWhatsAppMessage = (message) => readMetadata(message?.metadata)?.channel === "WHATSAPP";

const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

const getSentAt = (message) => Number(message.externalCreatedAt) || new Date(message.createdAt).getTime();

export const findDomitsOnlyReason = ({ messages, userId, isWhatsAppConnected, now }) => {
  const latestFromGuest = messages.filter((message) => (message.senderId || message.userId) !== userId).at(-1);
  if (!isWhatsAppMessage(latestFromGuest)) return null;
  if (isWhatsAppConnected === false) return "DISCONNECTED";
  return now - getSentAt(latestFromGuest) > WHATSAPP_REPLY_WINDOW_MS ? "TOO_OLD" : null;
};
