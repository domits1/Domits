import { badRequest, forbidden } from "../util/httpErrors.js";

export const INBOX_PLATFORMS = Object.freeze(["DOMITS", "CHANNEX", "WHATSAPP"]);
const LOCKED_PLATFORMS = new Set(["DOMITS"]);

export const isAlwaysShown = (platform) => LOCKED_PLATFORMS.has(platform);

const toView = (saved) => {
  const savedEnabled = new Map(saved.map((row) => [row.platform, row.enabled]));
  return INBOX_PLATFORMS.map((platform) => ({
    platform,
    enabled: LOCKED_PLATFORMS.has(platform) || savedEnabled.get(platform) !== false,
    locked: LOCKED_PLATFORMS.has(platform),
  }));
};

const parseChoice = (choice, seen) => {
  const platform = String(choice?.platform || "").toUpperCase();
  if (!INBOX_PLATFORMS.includes(platform)) throw badRequest(`Unknown channel: ${choice?.platform}.`);
  if (LOCKED_PLATFORMS.has(platform)) throw badRequest("Domits messages always show in the inbox.");
  if (typeof choice.enabled !== "boolean") throw badRequest("enabled must be true or false.");
  if (seen.has(platform)) throw badRequest(`Channel ${platform} is listed more than once.`);
  seen.add(platform);
  return { platform, enabled: choice.enabled };
};

export default class InboxChannelPreferenceService {
  constructor({ repository }) {
    this.repository = repository;
  }

  requireHost(user) {
    if (!user?.isHost) throw forbidden("Host access is required.");
  }

  async get(user) {
    this.requireHost(user);
    return { channels: toView(await this.repository.listForHost(user.userId)) };
  }

  async update(user, body) {
    this.requireHost(user);
    if (!Array.isArray(body?.channels) || body.channels.length === 0) {
      throw badRequest("channels must be a non-empty list.");
    }
    const seen = new Set();
    const choices = body.channels.map((choice) => parseChoice(choice, seen));
    return { channels: toView(await this.repository.saveForHost(user.userId, choices)) };
  }
}
