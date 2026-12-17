import { randomUUID } from "node:crypto";
import IntegrationAccountRepository from "../.shared/integrations/repositories/integrationAccountRepository.js";
import IntegrationPropertyRepository from "../.shared/integrations/repositories/integrationPropertyRepository.js";
import IntegrationRoomTypeRepository from "../.shared/integrations/repositories/integrationRoomTypeRepository.js";
import IntegrationRatePlanRepository from "../.shared/integrations/repositories/integrationRatePlanRepository.js";
import IntegrationSyncRepository from "../.shared/integrations/repositories/integrationSyncRepository.js";
import ChannexExternalBookingImportRepository from "../.shared/channelManagement/repositories/channexExternalBookingImportRepository.js";
import SiteMinderAriOutboxWriter from "../.shared/channelManagement/services/siteMinderAriOutboxWriter.js";
import ReservationLinkRepository from "../.shared/integrations/repositories/reservationLinkRepository.js";
import { SiteMinderRestClient } from "../data/siteMinderRestClient.js";
import { SiteMinderSoapClient } from "../data/siteMinderSoapClient.js";
import { SiteMinderSecretRepository } from "../data/siteMinderSecretRepository.js";
import { SiteMinderFullSyncRepository } from "../data/siteMinderFullSyncRepository.js";
import { SiteMinderOutboxQueueRepository } from "../data/siteMinderOutboxQueueRepository.js";
import { VillaAvailabilityRepository } from "../data/villaAvailabilityRepository.js";
import { SiteMinderHostRepository } from "../data/siteMinderHostRepository.js";
import { readSiteMinderConfig } from "../util/siteMinderConfig.js";
import { SiteMinderAvailabilityPusher } from "./siteMinderAvailabilityPusher.js";
import { SiteMinderAvailabilityWorker } from "./siteMinderAvailabilityWorker.js";
import { SiteMinderFullSync } from "./siteMinderFullSync.js";
import { SiteMinderRestrictionsPusher } from "./siteMinderRestrictionsPusher.js";
import { SiteMinderRatesPusher } from "./siteMinderRatesPusher.js";
import { SiteMinderMappingService } from "./siteMinderMappingService.js";
import { SiteMinderHotelAssignment } from "./siteMinderHotelAssignment.js";
import { SiteMinderHotelOverview } from "./siteMinderHotelOverview.js";
import { SiteMinderInventoryService } from "./siteMinderInventoryService.js";
import { SiteMinderReservationsReader } from "./siteMinderReservationsReader.js";
import { SiteMinderReservationImporter } from "./siteMinderReservationImporter.js";
import { SiteMinderReservationSync } from "./siteMinderReservationSync.js";
import { SITEMINDER_BOOKING_PROFILE } from "../util/reservationBookings.js";

export const createSiteMinderServices = async ({ env = process.env, secretRepository } = {}) => {
  const config = readSiteMinderConfig(env);
  const secrets = secretRepository || new SiteMinderSecretRepository({ secretName: config.secretName });
  const { username, password } = await secrets.getCredentials();
  const login = { pmsCode: config.pmsCode, username, password, ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}) };

  const tables = {
    accounts: new IntegrationAccountRepository(),
    props: new IntegrationPropertyRepository(),
    roomTypes: new IntegrationRoomTypeRepository(),
    ratePlans: new IntegrationRatePlanRepository(),
  };
  const soapClient = new SiteMinderSoapClient(login);
  const reservations = new SiteMinderReservationsReader({ soapClient });
  const inventory = new SiteMinderInventoryService({
    ...tables,
    availabilityPusher: new SiteMinderAvailabilityPusher({ soapClient }),
    restrictionsPusher: new SiteMinderRestrictionsPusher({ soapClient }),
    ratesPusher: new SiteMinderRatesPusher({ soapClient }),
    currency: config.currency,
  });
  const restClient = new SiteMinderRestClient(login);
  const fullSync = new SiteMinderFullSync({
    queue: new SiteMinderFullSyncRepository({ writer: new SiteMinderAriOutboxWriter({ env }) }),
  });

  return {
    mapping: new SiteMinderMappingService({
      ...tables,
      fullSync,
      restClient,
      propertyLookup: new ChannexExternalBookingImportRepository(),
    }),
    hotelAssignment: new SiteMinderHotelAssignment({
      accounts: tables.accounts,
      props: tables.props,
      restClient,
      hostLookup: new SiteMinderHostRepository(),
      credentialsRef: config.secretName,
      newId: randomUUID,
    }),
    hotelOverview: new SiteMinderHotelOverview({ accounts: tables.accounts, roomTypes: tables.roomTypes, restClient }),
    inventory,
    fullSync,
    availabilityWorker: new SiteMinderAvailabilityWorker({
      ...tables,
      queue: new SiteMinderOutboxQueueRepository(),
      villas: new VillaAvailabilityRepository(),
      locks: new IntegrationSyncRepository(),
      inventory,
    }),
    reservations,
    reservationSync: new SiteMinderReservationSync({
      reader: reservations,
      importer: new SiteMinderReservationImporter({
        ...tables,
        bookings: new ChannexExternalBookingImportRepository({ profile: SITEMINDER_BOOKING_PROFILE }),
        resLinks: new ReservationLinkRepository(),
        currency: config.currency,
      }),
    }),
  };
};

export default createSiteMinderServices;
