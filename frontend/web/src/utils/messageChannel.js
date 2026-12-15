const readMetadata = (metadata) => {
  if (typeof metadata !== "string") return metadata;
  try {
    return JSON.parse(metadata);
  } catch {
    return null;
  }
};

export const isWhatsAppMessage = (message) => readMetadata(message?.metadata)?.channel === "WHATSAPP";
