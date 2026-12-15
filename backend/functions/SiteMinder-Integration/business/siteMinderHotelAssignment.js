import { SITEMINDER_CHANNEL } from "../util/siteMinderConfig.js";
import { SiteMinderMappingError, requireText } from "./siteMinderMappingError.js";
import { readHotelRooms } from "./siteMinderHotelRooms.js";

const isActive = (row) => String(row?.status ?? "").toUpperCase() === "ACTIVE";

export class SiteMinderHotelAssignment {
  constructor({ accounts, props, restClient, hostLookup, credentialsRef, now = () => Date.now(), newId, logger = console }) {
    Object.assign(this, { accounts, props, restClient, hostLookup, credentialsRef, now, newId, logger });
  }

  async assign({ userId, hotelCode }) {
    const owner = requireText(userId, "userId");
    const hotel = requireText(hotelCode, "hotelCode");

    if (!(await this.hostLookup.hasProperties(owner))) {
      throw new SiteMinderMappingError("SITEMINDER_HOST_NOT_FOUND", `User ${owner} has no Domits property`);
    }
    const rooms = await readHotelRooms({ restClient: this.restClient, hotelCode: hotel, logger: this.logger });
    const summary = { hotelCode: hotel, userId: owner, roomTypes: rooms.length };

    const existing = await this.accounts.findByChannelAndExternalAccountId(SITEMINDER_CHANNEL, hotel);
    if (!existing) {
      const account = await this.#create(owner, hotel);
      return { outcome: "ASSIGNED", ...summary, integrationAccountId: account.id };
    }
    if (existing.userId === owner) {
      return { outcome: "ALREADY_ASSIGNED", ...summary, integrationAccountId: existing.id };
    }
    const previousUserId = existing.userId;
    await this.#move(existing, owner, hotel);
    return { outcome: "MOVED", ...summary, previousUserId, integrationAccountId: existing.id };
  }

  async #create(userId, hotelCode) {
    const now = this.now();
    return this.accounts.create({
      id: this.newId(),
      userId,
      channel: SITEMINDER_CHANNEL,
      externalAccountId: hotelCode,
      displayName: `SiteMinder ${hotelCode}`,
      status: "CONNECTED",
      credentialsRef: this.credentialsRef,
      lastSuccessfulSyncAt: null,
      lastFailedSyncAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  async #move(account, userId, hotelCode) {
    const hasLinkedVilla = (await this.props.listByAccountId(account.id)).some(isActive);
    const moved = !hasLinkedVilla && (await this.accounts.reassignUserIfCurrent(account.id, account.userId, userId));
    if (!moved) {
      throw new SiteMinderMappingError(
        "SITEMINDER_HOTEL_ASSIGNED_TO_OTHER_HOST",
        `SiteMinder hotel ${hotelCode} is assigned to another Domits host`
      );
    }
  }
}

export default SiteMinderHotelAssignment;
