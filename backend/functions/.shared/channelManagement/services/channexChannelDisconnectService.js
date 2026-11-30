import IntegrationAccountRepository from "../../integrations/repositories/integrationAccountRepository.js";
import IntegrationPropertyRepository from "../../integrations/repositories/integrationPropertyRepository.js";
import ChannexCredentialStore from "../providers/channex/credentialStore.js";
import ChannexProviderClient from "../providers/channex/providerClient.js";
import ChannelIntegrationChannelRepository from "../repositories/channelIntegrationChannelRepository.js";
import ListingDistributionRepository from "../repositories/listingDistributionRepository.js";
import { refuseUnlessHostListing } from "../utils/hostListingAccess.js";

// Switching one OTA off (design note D5, #506). This request only checks and marks the channel
// DISCONNECTING; the outbox worker closes the dates (availability 0), waits a minute and deactivates.
// The host gets an answer at once, and a failed Channex call is retried by the worker, not by the host.
//
//   listing is the host's ─▶ distribution turned on ─▶ channel is on this listing's Channex property
//      ─▶ already DISCONNECTING?  yes ─▶ 202, no write (the worker's wait is not restarted)
//      ─▶ inactive in Channex?    yes ─▶ 200 DISCONNECTED, nothing to close
//      ─▶ row DISCONNECTING ─▶ 202

const bad = (statusCode, response) => ({ statusCode, response });

const CHANNEL = "CHANNEX";
const ACTIVE = "ACTIVE";
const DISCONNECTING = "DISCONNECTING";
const DISCONNECTED = "DISCONNECTED";

// Without the key or Channex's answer Domits cannot check the channel, so nothing is marked. Logged with
// the reason, because the host only sees "try again".
const tryAgainLater = (domitsPropertyId, reason) => {
  console.error(JSON.stringify({ event: "CHANNEX_DISCONNECT_CHANNELS_UNAVAILABLE", domitsPropertyId, error: reason }));
  return bad(503, {
    error: "Channex could not be reached, so nothing was changed. Try again in a few minutes.",
    errorCode: "DISTRIBUTION_TRY_AGAIN",
  });
};

const channelAnswer =(statusCode, { channexChannelId, otaCode }, label) => ({
  statusCode,
  response: { channel: { channexChannelId, otaCode, label } },
});

export default class ChannexChannelDisconnectService {
  constructor({
    listings = new ListingDistributionRepository(),
    accounts = new IntegrationAccountRepository(),
    props = new IntegrationPropertyRepository(),
    credentialStore = new ChannexCredentialStore(),
    channex = new ChannexProviderClient(),
    channels = new ChannelIntegrationChannelRepository(),
    now = () => Date.now(),
  } = {}) {
    Object.assign(this, { listings, accounts, props, credentialStore, channex, channels, now });
  }

  async requestDisconnect({ userId, domitsPropertyId, channexChannelId }) {
    const listing = await this.listings.findListing(domitsPropertyId);
    const refusal = refuseUnlessHostListing(listing, userId);
    if (refusal) return refusal;

    const mapping = await this.findLiveMapping(userId, listing.propertyId);
    if (!mapping) {
      return bad(409, {
        error: "Distribution is not turned on for this listing, so there is nothing to disconnect.",
        errorCode: "DISTRIBUTION_NOT_TURNED_ON",
      });
    }

    let secret;
    try {
      secret = await this.credentialStore.readSecretOrNull(mapping.account.credentialsRef);
    } catch (error) {
      return tryAgainLater(listing.propertyId, error?.message);
    }
    if (!secret?.apiKey) {
      return bad(503, {
        error: "Distribution is not available right now. Please contact support.",
        errorCode: "DISTRIBUTION_NOT_CONFIGURED",
      });
    }

    const listed = await this.channex.listChannels({ apiKey: secret.apiKey }, mapping.externalPropertyId);
    if (!listed.success) return tryAgainLater(listing.propertyId, listed.errorCode);

    const channel = listed.channels.find((item) => item.channexChannelId === channexChannelId);
    if (!channel) {
      return bad(404, {
        error: "This channel is not connected to this listing. Refresh the page to see the current channels.",
        errorCode: "DISTRIBUTION_CHANNEL_NOT_FOUND",
      });
    }

    const existing = await this.channels.findByChannexChannelId(channexChannelId);
    if (existing?.status === DISCONNECTING) return channelAnswer(202, channel, DISCONNECTING);
    if (channel.isActive === false) return channelAnswer(200, channel, DISCONNECTED);

    try {
      await this.channels.startDisconnect({
        channexChannelId,
        otaCode: channel.otaCode,
        integrationPropertyId: mapping.id,
        domitsPropertyId: listing.propertyId,
        hostId: userId,
        now: this.now(),
      });
    } catch (error) {
      await this.rethrowUnlessAlreadyDisconnecting(channexChannelId, error);
    }
    return channelAnswer(202, channel, DISCONNECTING);
  }

  // Two first requests for one channel both insert; the unique index refuses the second. Reading the row
  // again decides it, whatever error DSQL gave: DISCONNECTING means the other request already started it.
  async rethrowUnlessAlreadyDisconnecting(channexChannelId, error) {
    const row = await this.channels.findByChannexChannelId(channexChannelId);
    if (row?.status !== DISCONNECTING) throw error;
  }

  // Same rule as the connect screen: only a live (ACTIVE) mapping has a Channex property with channels.
  async findLiveMapping(userId, domitsPropertyId) {
    const account = await this.accounts.findByUserIdAndChannel(userId, CHANNEL);
    if (!account) return null;
    const mapping = await this.props.findInUseByAccountAndListing(account.id, domitsPropertyId);
    if (mapping?.status !== ACTIVE || !mapping.externalPropertyId) return null;
    return { ...mapping, account };
  }
}
