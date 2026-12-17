import IntegrationAccountRepository from "../integrations/repositories/integrationAccountRepository.js";
import IntegrationPropertyRepository from "../integrations/repositories/integrationPropertyRepository.js";
import IntegrationRatePlanRepository from "../integrations/repositories/integrationRatePlanRepository.js";
import IntegrationRoomTypeRepository from "../integrations/repositories/integrationRoomTypeRepository.js";
import IntegrationSyncRepository from "../integrations/repositories/integrationSyncRepository.js";
import ReservationLinkRepository from "../integrations/repositories/reservationLinkRepository.js";
import ChannexBookingAvailabilityBridge, {
  ChannexBookingAvailabilityRepository,
} from "./channexBookingAvailabilityBridge.js";
import { CHANNEX_STATUS } from "./channelManagementConstants.js";
import ChannelManagementService from "./channelManagementService.js";
import ChannexCredentialStore from "./providers/channex/credentialStore.js";
import ChannexWebhookSecretVerifier from "./providers/channex/webhookSecretVerifier.js";
import { createSecretsClient } from "./providers/integrationCredentialStore.js";
import ChannexProviderClient from "./providers/channex/providerClient.js";
import HoliduCredentialStore from "./providers/holidu/credentialStore.js";
import HoliduProviderClient from "./providers/holidu/providerClient.js";
import ChannexAriOutboxRepository from "./repositories/channexAriOutboxRepository.js";
import ChannexBookingRevisionRepository from "./repositories/channexBookingRevisionRepository.js";
import ChannelManagementSchemaRepository from "./repositories/channelManagementSchemaRepository.js";
import ChannexExternalBookingImportRepository from "./repositories/channexExternalBookingImportRepository.js";
import ChannexHealthRepository from "./repositories/channexHealthRepository.js";
import ChannexSyncEvidenceRepository from "./repositories/channexSyncEvidenceRepository.js";
import ChannexAriExecutionService from "./services/channexAriExecutionService.js";
import ChannexAriOutboxWorker from "./services/channexAriOutboxWorker.js";
import ChannexAriOutboxWriter from "./services/channexAriOutboxWriter.js";
import ChannexChannelDisconnectWorker from "./services/channexChannelDisconnectWorker.js";
import ChannelIntegrationChannelRepository from "./repositories/channelIntegrationChannelRepository.js";
import Database from "../integrations/ORM/index.js";
import { withDsqlRetry } from "../dsqlRetry.js";
import ChannexHealthService from "./services/channexHealthService.js";
import ChannexChannelDisconnectService from "./services/channexChannelDisconnectService.js";
import ChannexConnectSessionService from "./services/channexConnectSessionService.js";
import ChannexDistributionListingsService from "./services/channexDistributionListingsService.js";
import ChannexProvisioningService from "./services/channexProvisioningService.js";
import { outboxTimeBudgetMs } from "./utils/channexAriOutboxPlanning.js";
import { CHANNEL_CHANNEX, isActiveChannexPropertyMapping } from "./utils/channexBookingPollUtils.js";
import ChannexAriSchemaGuard from "./services/channexAriSchemaGuard.js";
import ChannexAriOrchestrationService from "./services/channexAriOrchestrationService.js";
import ChannexAriPayloadService from "./services/channexAriPayloadService.js";
import ChannexAvailabilitySyncService from "./services/channexAvailabilitySyncService.js";
import ChannexBookingPollingService from "./services/channexBookingPollingService.js";
import ChannexBookingRevisionImportService from "./services/channexBookingRevisionImportService.js";
import ChannexBookingWebhookService from "./services/channexBookingWebhookService.js";
import ChannexDiagnosticsService from "./services/channexDiagnosticsService.js";
import ChannexFullSyncService from "./services/channexFullSyncService.js";
import ChannexMappingService from "./services/channexMappingService.js";
import {
  summarizeChannexGroupedPayloads,
} from "./utils/channexAriPayloadUtils.js";
import {
  buildSyncDateRangeValidationFailure,
  collectErrorsFromResultList,
  collectTaskIdsFromResultList,
  collectWarningsFromResultList,
  deriveEvidenceOutcome,
  formatChannexAvailabilityProviderResult,
  formatChannexRestrictionProviderResult,
  resultListHasErrors,
  resultListHasWarnings,
} from "./utils/channexAriExecutionUtils.js";

// The full sync that ends a switch-off (D5) reopens the listing's other OTAs. Unlike the go-live one it throws:
// the switch-off worker then counts the failure and repeats the step, so the other OTAs never stay closed quietly.
const queueSwitchOffFullSync = async (domitsPropertyId) => {
  const client = await Database.getInstance();
  return withDsqlRetry(() =>
    client.transaction((manager) => new ChannexAriOutboxWriter().enqueueChannexFullSync(manager, { domitsPropertyId }))
  );
};

const appendMissingMappingNotes = (notes, missingMappings) =>
  Array.isArray(missingMappings) && missingMappings.length
    ? [...notes, `Missing mappings: ${missingMappings.join(", ")}`]
    : notes;

const CHANNEX_BOOKING_WEBHOOK_SECRET_NAME = "domits/channex/webhook/bookings";

const describeLocalError = (error) => ({
  code: error?.code || error?.name || "INTERNAL_ERROR",
  message: error?.message || "Unknown error",
  method: error?.method ?? null,
  endpoint: error?.endpoint ?? null,
  httpStatus: error?.status ?? error?.httpStatus ?? null,
  responseBody: error?.responseBody ?? error?.providerResponse ?? null,
});

export default class ChannelManagementApiService {
  constructor({
    accounts = new IntegrationAccountRepository(),
    props = new IntegrationPropertyRepository(),
    ratePlans = new IntegrationRatePlanRepository(),
    roomTypes = new IntegrationRoomTypeRepository(),
    sync = new IntegrationSyncRepository(),
    resLinks = new ReservationLinkRepository(),
    channexEvidence = new ChannexSyncEvidenceRepository(),
    channexBookingRevisions = new ChannexBookingRevisionRepository(),
    bookingAvailabilityRepository = new ChannexBookingAvailabilityRepository(),
    externalBookingImportRepository = new ChannexExternalBookingImportRepository(),
    channexBookingAvailabilityBridge = new ChannexBookingAvailabilityBridge(),
    holiduCredentialStore = new HoliduCredentialStore(),
    holiduProviderClient = new HoliduProviderClient(),
    channexCredentialStore = new ChannexCredentialStore(),
    channexProviderClient = new ChannexProviderClient(),
    channexWebhookSecretVerifier = new ChannexWebhookSecretVerifier({
      secrets: createSecretsClient(process.env.AWS_REGION || "eu-north-1"),
      secretName: CHANNEX_BOOKING_WEBHOOK_SECRET_NAME,
    }),
  } = {}) {
    this.accounts = accounts;
    this.props = props;
    this.channexWebhookSecretVerifier = channexWebhookSecretVerifier;
    this.channelManagementService = new ChannelManagementService({
      accounts,
      sync,
      holiduCredentialStore,
      holiduProviderClient,
      channexCredentialStore,
      channexProviderClient,
    });
    this.channexMappingService = new ChannexMappingService({
      accounts,
      props,
      ratePlans,
      roomTypes,
      channexCredentialStore,
      channexProviderClient,
      propertyLookup: externalBookingImportRepository,
    });
    this.channexAriPayloadService = new ChannexAriPayloadService({
      channexMappingService: this.channexMappingService,
      bookingAvailabilityRepository,
      getChannexAriTargets: (...args) => this.getChannexAriTargets(...args),
    });
    this.channexDiagnosticsService = new ChannexDiagnosticsService({
      accounts,
      channexEvidence,
    });
    this.channexAriExecutionService = new ChannexAriExecutionService({
      accounts,
      channexCredentialStore,
      channexProviderClient,
      finalizeChannexSyncResult: (...args) => this.finalizeChannexSyncResult(...args),
      previewChannexAriPayloads: (...args) => this.previewChannexAriPayloads(...args),
      previewChannexAvailabilityPayloads: (...args) =>
        this.previewChannexAvailabilityPayloads(...args),
      previewChannexRestrictionRatePayloads: (...args) =>
        this.previewChannexRestrictionRatePayloads(...args),
    });
    this.channexAriOrchestrationService = new ChannexAriOrchestrationService({
      createChannexSyncFinalizer: (...args) => this.createChannexSyncFinalizer(...args),
      getChannexAriTargets: (...args) => this.getChannexAriTargets(...args),
      syncChannexAvailability: (...args) => this.syncChannexAvailability(...args),
      syncChannexRestrictions: (...args) => this.syncChannexRestrictions(...args),
    });
    this.channexFullSyncService = new ChannexFullSyncService({
      channexProviderClient,
      normalizeChannexFullSyncDateContext: (...args) =>
        this.normalizeChannexFullSyncDateContext(...args),
      buildChannexFullSyncPayloadContext: (...args) =>
        this.buildChannexFullSyncPayloadContext(...args),
      buildChannexFullSyncAvailabilityPayloadContext: (...args) =>
        this.buildChannexFullSyncAvailabilityPayloadContext(...args),
      buildChannexFullSyncRestrictionsPayloadContext: (...args) =>
        this.buildChannexFullSyncRestrictionsPayloadContext(...args),
      finalizeChannexSyncResult: (...args) => this.finalizeChannexSyncResult(...args),
      getChannexAriTargets: (...args) => this.getChannexAriTargets(...args),
      buildChannexAriTargetsFailureEvidencePatch: (...args) =>
        this.buildChannexAriTargetsFailureEvidencePatch(...args),
      buildChannexMultiStepMappingSnapshot: (...args) =>
        this.buildChannexMultiStepMappingSnapshot(...args),
      buildBlockedChannexMultiStepSyncResult: (...args) =>
        this.buildBlockedChannexMultiStepSyncResult(...args),
      resolveChannexSyncCredentialContext: (...args) =>
        this.resolveChannexSyncCredentialContext(...args),
      logChannexFullCertificationSync: (...args) =>
        this.channexDiagnosticsService.logChannexFullCertificationSync(...args),
    });
    this.channexBookingRevisionImportService =
      new ChannexBookingRevisionImportService({
        accounts,
        props,
        ratePlans,
        roomTypes,
        resLinks,
        channexBookingRevisions,
        externalBookingImportRepository,
        channexCredentialStore,
        channexProviderClient,
        finalizeChannexSyncResult: (...args) => this.finalizeChannexSyncResult(...args),
      });
    this.channexAvailabilitySyncService = new ChannexAvailabilitySyncService({
      channexBookingAvailabilityBridge,
      channexProviderClient,
      createChannexSyncFinalizer: (...args) => this.createChannexSyncFinalizer(...args),
      buildSyncDateRangeValidationFailure,
      appendMissingMappingNotes,
      getChannexAriTargets: (...args) => this.getChannexAriTargets(...args),
      buildChannexAriTargetsFailureEvidencePatch: (...args) =>
        this.buildChannexAriTargetsFailureEvidencePatch(...args),
      buildChannexMultiStepMappingSnapshot: (...args) =>
        this.buildChannexMultiStepMappingSnapshot(...args),
      buildChannexFullSyncAvailabilityPayloadContext: (...args) =>
        this.buildChannexFullSyncAvailabilityPayloadContext(...args),
      buildChannexFullSyncPayloadContext: (...args) =>
        this.buildChannexFullSyncPayloadContext(...args),
      resolveChannexSyncCredentialContext: (...args) =>
        this.resolveChannexSyncCredentialContext(...args),
      summarizeChannexGroupedPayloads,
      formatChannexAvailabilityProviderResult,
      formatChannexRestrictionProviderResult,
      collectTaskIdsFromResultList,
      collectWarningsFromResultList,
      collectErrorsFromResultList,
      resultListHasErrors,
      resultListHasWarnings,
      deriveEvidenceOutcome,
      describeLocalError,
    });
    this.channexBookingPollingService = new ChannexBookingPollingService({
      accounts,
      props,
      sync,
      channexCredentialStore,
      pullLatestChannexBookingsForResolvedContext: (...args) =>
        this.channexBookingRevisionImportService.pullLatestChannexBookingsForResolvedContext(
          ...args
        ),
    });
    this.channexBookingWebhookService = new ChannexBookingWebhookService({
      props,
      accounts,
      channexCredentialStore,
      sync,
      pullLatestChannexBookingsForResolvedContext: (...args) =>
        this.channexBookingRevisionImportService.pullLatestChannexBookingsForResolvedContext(...args),
    });
    const channels = new ChannelIntegrationChannelRepository();
    this.channexAriOutboxWorker = new ChannexAriOutboxWorker({
      outbox: new ChannexAriOutboxRepository(),
      props,
      accounts,
      sync,
      schemaGuard: new ChannexAriSchemaGuard(new ChannelManagementSchemaRepository()),
      syncCalendarChange: (...args) => this.syncChannexCalendarChange(...args),
      channels,
      // Design note D5: the switch-off shares the outbox's listing lock, so the two never touch one listing at once.
      disconnects: new ChannexChannelDisconnectWorker({
        channels,
        props,
        accounts,
        roomTypes,
        ratePlans,
        credentialStore: channexCredentialStore,
        channex: channexProviderClient,
        queueFullSync: queueSwitchOffFullSync,
        locks: {
          tryLock: (accountId, domitsPropertyId) => this.channexAriOutboxWorker.tryLock(accountId, domitsPropertyId),
          unlock: (accountId, domitsPropertyId) => this.channexAriOutboxWorker.unlock(accountId, domitsPropertyId),
        },
      }),
    });
    this.channexHealthService = new ChannexHealthService({
      healthRepository: new ChannexHealthRepository({ integrationAccounts: accounts }),
    });
  }

  async getChannexHealth() {
    return this.channexHealthService.getHealth();
  }

  async turnOnDistribution({ userId, domitsPropertyId, chosenTimezone }) {
    this.channexProvisioningService ??= new ChannexProvisioningService();
    return this.channexProvisioningService.provisionListing({ userId, domitsPropertyId, chosenTimezone });
  }

  async createDistributionConnectSession({ userId, domitsPropertyId }) {
    this.channexConnectSessionService ??= new ChannexConnectSessionService();
    return this.channexConnectSessionService.createConnectSession({ userId, domitsPropertyId });
  }

  async listDistributionListings({ userId }) {
    this.channexDistributionListingsService ??= new ChannexDistributionListingsService();
    return this.channexDistributionListingsService.listHostListings({ userId });
  }

  async refreshDistributionListing({ userId, domitsPropertyId }) {
    this.channexDistributionListingsService ??= new ChannexDistributionListingsService();
    return this.channexDistributionListingsService.refreshListing({ userId, domitsPropertyId });
  }

  async disconnectDistributionChannel({ userId, domitsPropertyId, channexChannelId }) {
    this.channexChannelDisconnectService ??= new ChannexChannelDisconnectService();
    return this.channexChannelDisconnectService.requestDisconnect({ userId, domitsPropertyId, channexChannelId });
  }

  async verifyChannexBookingWebhookSecret(headers) {
    return this.channexWebhookSecretVerifier.verify(headers);
  }

  async receiveChannexBookingWebhook(...args) {
    return this.channexBookingWebhookService.receiveBookingEvent(...args);
  }

  async connectHolidu(...args) {
    return this.channelManagementService.connectHolidu(...args);
  }

  async checkHoliduStatus(...args) {
    return this.channelManagementService.checkHoliduStatus(...args);
  }

  async disconnectHolidu(...args) {
    return this.channelManagementService.disconnectHolidu(...args);
  }

  // While an account is not connected, the outbox skips its changes instead of sending them. So
  // when it is connected again, every active mapping starts over with its complete current state
  // (#3572), the same full sync a newly saved mapping gets (#3282). A first connection has no
  // mappings yet, and an account that stayed connected missed nothing.
  async connectChannex(body) {
    const previous = await this.accounts.findByUserIdAndChannel(body?.userId, CHANNEL_CHANNEX);
    const result = await this.channelManagementService.connectChannex(body);
    if (result?.statusCode !== 200) return result;

    const reconnected =
      Boolean(previous) && previous.status !== CHANNEX_STATUS.CONNECTED && result.response?.connected === true;
    const fullSyncQueuedCount = reconnected ? await this.queueFullSyncForActiveMappings(previous.id) : 0;
    return { ...result, response: { ...result.response, fullSyncQueuedCount } };
  }

  async queueFullSyncForActiveMappings(integrationAccountId) {
    const mappings = await this.props.listByAccountId(integrationAccountId);
    const activeMappings = (mappings || []).filter(isActiveChannexPropertyMapping);
    let queued = 0;
    // One at a time: each full sync is its own transaction, and a failed one is logged inside.
    for (const mapping of activeMappings) {
      if (await this.channexMappingService.queueGoLiveFullSync(mapping.domitsPropertyId)) queued += 1;
    }
    return queued;
  }

  async checkChannexStatus(...args) {
    return this.channelManagementService.checkChannexStatus(...args);
  }

  async disconnectChannex(...args) {
    return this.channelManagementService.disconnectChannex(...args);
  }

  async listChannexProperties(...args) {
    return this.channexMappingService.listChannexProperties(...args);
  }

  async listChannexRoomTypes(...args) {
    return this.channexMappingService.listChannexRoomTypes(...args);
  }

  async listChannexRatePlans(...args) {
    return this.channexMappingService.listChannexRatePlans(...args);
  }

  async linkChannexProperty(...args) {
    return this.channexMappingService.linkChannexProperty(...args);
  }

  async linkChannexRoomType(...args) {
    return this.channexMappingService.linkChannexRoomType(...args);
  }

  async linkChannexRatePlan(...args) {
    return this.channexMappingService.linkChannexRatePlan(...args);
  }

  async saveChannexSetupMapping(...args) {
    return this.channexMappingService.saveChannexSetupMapping(...args);
  }

  async listLinkedChannexRoomTypes(...args) {
    return this.channexMappingService.listLinkedChannexRoomTypes(...args);
  }

  async listLinkedChannexRatePlans(...args) {
    return this.channexMappingService.listLinkedChannexRatePlans(...args);
  }

  async getChannexAriTargets(...args) {
    return this.channexMappingService.getChannexAriTargets(...args);
  }

  async previewChannexAri(...args) {
    return this.channexAriPayloadService.previewChannexAri(...args);
  }

  async previewChannexAriPayloads(...args) {
    return this.channexAriPayloadService.previewChannexAriPayloads(...args);
  }

  async previewChannexAvailabilityPayloads(...args) {
    return this.channexAriPayloadService.previewChannexAvailabilityPayloads(...args);
  }

  async previewChannexRestrictionRatePayloads(...args) {
    return this.channexAriPayloadService.previewChannexRestrictionRatePayloads(...args);
  }

  async finalizeChannexSyncResult(...args) {
    return this.channexDiagnosticsService.finalizeChannexSyncResult(...args);
  }

  async listChannexSyncEvidence(...args) {
    return this.channexDiagnosticsService.listChannexSyncEvidence(...args);
  }

  async getChannexSyncEvidence(...args) {
    return this.channexDiagnosticsService.getChannexSyncEvidence(...args);
  }

  async getLatestChannexSyncEvidenceSummary(...args) {
    return this.channexDiagnosticsService.getLatestChannexSyncEvidenceSummary(...args);
  }

  async listChannexBookingRevisions(...args) {
    return this.channexBookingRevisionImportService.listChannexBookingRevisions(...args);
  }

  async receiveChannexBookingRevisions(...args) {
    return this.channexBookingRevisionImportService.receiveChannexBookingRevisions(...args);
  }

  async pullLatestChannexBookings(...args) {
    return this.channexBookingRevisionImportService.pullLatestChannexBookings(...args);
  }

  async pollLatestChannexBookings(...args) {
    return this.channexBookingPollingService.pollLatestChannexBookings(...args);
  }

  async processChannexAriOutbox({ remainingTimeMs } = {}) {
    const timeBudgetMs = outboxTimeBudgetMs(remainingTimeMs);
    return { statusCode: 200, response: await this.channexAriOutboxWorker.run({ timeBudgetMs }) };
  }

  async acknowledgeChannexBookingRevisions(...args) {
    return this.channexBookingRevisionImportService.acknowledgeChannexBookingRevisions(...args);
  }

  resolveChannexSyncCredentialContext(...args) {
    return this.channexAriExecutionService.resolveChannexSyncCredentialContext(...args);
  }

  createChannexSyncFinalizer(...args) {
    return this.channexAriExecutionService.createChannexSyncFinalizer(...args);
  }

  async syncChannexBookingAvailability(...args) {
    return this.channexAvailabilitySyncService.syncChannexBookingAvailability(...args);
  }

  async syncChannexCalendarChange(...args) {
    return this.channexAvailabilitySyncService.syncChannexCalendarChange(...args);
  }

  async syncChannexAvailability(...args) {
    return this.channexAriExecutionService.syncChannexAvailability(...args);
  }

  async syncChannexRestrictions(...args) {
    return this.channexAriExecutionService.syncChannexRestrictions(...args);
  }

  normalizeChannexFullSyncDateContext(...args) {
    return this.channexAriPayloadService.normalizeChannexFullSyncDateContext(...args);
  }

  async buildChannexFullSyncPayloadContext(...args) {
    return this.channexAriPayloadService.buildChannexFullSyncPayloadContext(...args);
  }

  async buildChannexFullSyncAvailabilityPayloadContext(...args) {
    return this.channexAriPayloadService.buildChannexFullSyncAvailabilityPayloadContext(...args);
  }

  async buildChannexFullSyncRestrictionsPayloadContext(...args) {
    return this.channexAriPayloadService.buildChannexFullSyncRestrictionsPayloadContext(...args);
  }

  buildChannexMultiStepMappingSnapshot(...args) {
    return this.channexAriOrchestrationService.buildChannexMultiStepMappingSnapshot(...args);
  }

  buildChannexAriTargetsFailureEvidencePatch(...args) {
    return this.channexAriOrchestrationService.buildChannexAriTargetsFailureEvidencePatch(...args);
  }

  buildBlockedChannexMultiStepSyncResult(...args) {
    return this.channexAriOrchestrationService.buildBlockedChannexMultiStepSyncResult(...args);
  }

  async syncChannexAri(...args) {
    return this.channexAriOrchestrationService.syncChannexAri(...args);
  }

  async syncChannexFull(...args) {
    return this.channexFullSyncService.syncChannexFull(...args);
  }

}
