import { getIdToken } from "../../../../services/getAccessToken";
import { UNIFIED_MESSAGING_API, requireMessagingToken } from "./messagingService";

const request = async (method, body) => {
  const token = requireMessagingToken(await getIdToken());
  const response = await fetch(`${UNIFIED_MESSAGING_API}/messaging-preferences`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(payload?.message || `Messaging preferences request failed with status ${response.status}.`);
  }
  return payload;
};

export const getMessagingPreferences = () => request("GET");

export const updateMessagingPreference = (platform, enabled) =>
  request("PATCH", { channels: [{ platform, enabled }] });
