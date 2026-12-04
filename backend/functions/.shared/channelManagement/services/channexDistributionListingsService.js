import { ChannexBookingAvailabilityRepository } from "../channexBookingAvailabilityBridge.js";
import IntegrationAccountRepository from "../../integrations/repositories/integrationAccountRepository.js";
import IntegrationPropertyRepository from "../../integrations/repositories/integrationPropertyRepository.js";
import ChannexCredentialStore from "../providers/channex/credentialStore.js";
import ChannexProviderClient from "../providers/channex/providerClient.js";
import ChannelIntegrationChannelRepository from "../repositories/channelIntegrationChannelRepository.js";
import ChannexAriOutboxRepository from "../repositories/channexAriOutboxRepository.js";
import ListingDistributionRepository from "../repositories/listingDistributionRepository.js";
import { channelDisplayState } from "../utils/channelDisplayLabel.js";
import { refuseUnlessHostListing } from "../utils/hostListingAccess.js";
import { upcomingBookingCountsByOta } from "../utils/upcomingOtaBookings.js";
import { importExistingBookings } from "./channexExistingBookingsImport.js";
import { listingDistributionReadiness } from "../utils/listingDistributionReadiness.js";
import { TIMEZONE_PROBLEM, resolveListingTimezone } from "../utils/listingTimezone.js";

// The listings of the Distribution tab, in the shape the frontend cards read (design note D7, section 6).
// Channex is the source of truth for the OTAs; Domits' own channel row (D5) only adds whether the channel was
// connected, and a switch-off that is running, finished or failed.

const ok = (response) => ({ statusCode: 200, response });

const CHANNEL = "CHANNEX";
const ACTIVE = "ACTIVE";
const PROVISIONING = "PROVISIONING";
const DISTRIBUTION_STATUS = Object.freeze({ NOT_ENABLED: "NOT_ENABLED", PROVISIONING: "PROVISIONING", READY: "READY" });

// The tab asks for a timezone before turning on only where the country has zones with different times (D4).
const timezoneQuestionOf = (listing) => {
  const resolved = resolveListingTimezone({ country: listing.location?.country });
  return resolved.problem === TIMEZONE_PROBLEM.CHOICE_NEEDED
    ? { required: true, options: resolved.options }
    : { required: false, options: [] };
};

const distributionStatusOf = (mapping) => {
  if (mapping?.status === ACTIVE && mapping.externalPropertyId) return DISTRIBUTION_STATUS.READY;
  if (mapping?.status === PROVISIONING) return DISTRIBUTION_STATUS.PROVISIONING;
  return DISTRIBUTION_STATUS.NOT_ENABLED;
};

export default class ChannexDistributionListingsService {
  constructor({
    listings = new ListingDistributionRepository(),
    accounts = new IntegrationAccountRepository(),
    props = new IntegrationPropertyRepository(),
    outbox = new ChannexAriOutboxRepository(),
    channex = new ChannexProviderClient(),
    credentialStore = new ChannexCredentialStore(),
    channelRows = new ChannelIntegrationChannelRepository(),
    bookings = new ChannexBookingAvailabilityRepository(),
    importBookings = importExistingBookings,
    now = Date.now,
  } = {}) {
    Object.assign(this, {
      listings,
      accounts,
      props,
      outbox,
      channex,
      credentialStore,
      channelRows,
      bookings,
      importBookings,
      now,
    });
  }

  async listHostListings({ userId }) {
    const [hostListings, account] = await Promise.all([
      this.listings.findListingsByHost(userId),
      this.accounts.findByUserIdAndChannel(userId, CHANNEL),
    ]);
    const listings = await Promise.all(hostListings.map((listing) => this.describeListing(listing, account)));
    return ok({ listings });
  }

  async refreshListing({ userId, domitsPropertyId }) {
    const listing = await this.listings.findListing(domitsPropertyId);
    const refusal = refuseUnlessHostListing(listing, userId);
    if (refusal) return refusal;

    const account = await this.accounts.findByUserIdAndChannel(userId, CHANNEL);
    return ok({ listing: await this.describeListing(listing, account) });
  }

  async describeListing(listing, account) {
    const mapping = account ? await this.props.findInUseByAccountAndListing(account.id, listing.propertyId) : null;
    const status = distributionStatusOf(mapping);
    const readiness = listingDistributionReadiness(listing);
    const described = {
      propertyId: listing.propertyId,
      title: listing.title,
      readiness: { ready: readiness.ready, missing: readiness.missing ?? [] },
      distribution: { status },
      timezone: timezoneQuestionOf(listing),
      channels: [],
    };
    if (status !== DISTRIBUTION_STATUS.READY) return described;

    const channels = await this.readChannelsOrNull(account, mapping, listing);
    return channels ? { ...described, channels } : { ...described, channelsUnavailable: true };
  }

  async readChannelsOrNull(account, mapping, listing) {
    const domitsPropertyId = listing.propertyId;
    try {
      return await this.readChannels(account, mapping, listing);
    } catch (error) {
      console.error(
        JSON.stringify({ event: "CHANNEX_DISTRIBUTION_CHANNELS_UNAVAILABLE", domitsPropertyId, error: error?.message })
      );
      return null;
    }
  }

  // Throws when Channex or the key cannot answer, so the caller logs why and shows the OTAs as unknown,
  // never as live.
  //   Channex active, no row          ─▶ import its existing bookings, then save an ACTIVE row once
  //   Channex active, row DISCONNECTED ─▶ import again, then row back to ACTIVE (reconnected in the Channex screen)
  //   (an import that must be tried again leaves the row as it is, so the next load of the tab retries it)
  //   Channex inactive, row ACTIVE     ─▶ Needs attention: switched off in Channex itself
  //   row, channel gone from Channex   ─▶ the card stays, from the row (taken off or removed)
  async readChannels(account, mapping, listing) {
    const domitsPropertyId = listing.propertyId;
    const secret = await this.credentialStore.readSecretOrNull(account.credentialsRef);
    if (!secret?.apiKey) throw new Error("MISSING_API_KEY");
    const listed = await this.channex.listChannels({ apiKey: secret.apiKey }, mapping.externalPropertyId);
    if (!listed.success) throw new Error(listed.errorCode);
    const [pendingOutbox, rows, bookingCounts] = await Promise.all([
      this.outbox.hasWaitingRows(domitsPropertyId),
      this.channelRows.listByDomitsPropertyId(domitsPropertyId),
      this.readUpcomingBookingCountsOrNull(domitsPropertyId),
    ]);
    const rowByChannel = new Map(rows.map((row) => [row.channexChannelId, row]));
    const card = ({ channexChannelId, otaCode, rowStatus, isActive }) => ({
      channexChannelId,
      otaCode,
      ...channelDisplayState({ rowStatus, isActive, pendingOutbox }),
      upcomingBookingCount: bookingCounts ? (bookingCounts[otaCode] ?? 0) : null,
    });

    // In parallel: a channel seen for the first time waits on Channex for its import, and three in a row could
    // pass API Gateway's 29 s limit.
    const listedCards = await Promise.all(
      listed.channels.map(async (channel) => {
        const row = rowByChannel.get(channel.channexChannelId);
        const rowStatus = await this.keepRowInStep({ channel, row, mapping, listing, secret });
        return card({ ...channel, rowStatus });
      })
    );
    const listedIds = new Set(listed.channels.map((channel) => channel.channexChannelId));
    const goneCards = rows
      .filter((row) => !listedIds.has(row.channexChannelId))
      .map((row) => card({ ...row, rowStatus: row.status, isActive: false }));
    return [...listedCards, ...goneCards];
  }

  // Returns the row status to show. A failed write only costs the later detection, so it is logged and the
  // host still gets the channels.
  async keepRowInStep({ channel, row, mapping, listing, secret }) {
    const needsImport = channel.isActive === true && (!row || row.status === "DISCONNECTED");
    if (!needsImport) return row?.status;
    if (!(await this.importBookingsOrRetryLater(secret, channel))) return row?.status;
    try {
      if (!row) {
        await this.channelRows.rememberConnected({
          channexChannelId: channel.channexChannelId,
          otaCode: channel.otaCode,
          integrationPropertyId: mapping.id,
          domitsPropertyId: listing.propertyId,
          hostId: listing.hostId,
          now: this.now(),
        });
        return "ACTIVE";
      }
      await this.channelRows.markReconnected(row.id, this.now());
      return "ACTIVE";
    } catch (error) {
      const event = "CHANNEX_DISTRIBUTION_CHANNEL_ROW_FAILED";
      console.error(
        JSON.stringify({
          event,
          domitsPropertyId: listing.propertyId,
          channexChannelId: channel.channexChannelId,
          error: error?.message,
        })
      );
    }
    return row?.status;
  }

  // True when the import is done or cannot succeed; false means try again on the next load of the tab.
  async importBookingsOrRetryLater(secret, channel) {
    try {
      const imported = await this.importBookings({
        channex: this.channex,
        secret,
        channexChannelId: channel.channexChannelId,
      });
      return imported.done;
    } catch (error) {
      const event = "CHANNEX_EXISTING_BOOKINGS_IMPORT_FAILED";
      console.error(JSON.stringify({ event, channexChannelId: channel.channexChannelId, error: error?.message }));
      return false;
    }
  }

  // The count only adds a line to the switch-off dialog (D5), so a failed read leaves it out (null) instead of
  // hiding the labels.
  async readUpcomingBookingCountsOrNull(domitsPropertyId) {
    try {
      const rows = await this.bookings.countUpcomingBookingsBySource(domitsPropertyId, this.now());
      return upcomingBookingCountsByOta(rows);
    } catch (error) {
      const event = "CHANNEX_DISTRIBUTION_BOOKING_COUNT_UNAVAILABLE";
      console.error(JSON.stringify({ event, domitsPropertyId, error: error?.message }));
      return null;
    }
  }
}
