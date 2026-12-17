import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { SystemManagerRepository } from "../../data/repository/systemManagerRepository.js";

import { PropertyAmenityRepository } from "../../data/repository/propertyAmenityRepository.js";
import { PropertyRepository } from "../../data/repository/propertyRepository.js";
import { PropertyAvailabilityRepository } from "../../data/repository/propertyAvailabilityRepository.js";
import { PropertyAvailabilityRestrictionRepository } from "../../data/repository/propertyAvailabilityRestrictionRepository.js";
import { PropertyCheckInRepository } from "../../data/repository/propertyCheckInRepository.js";
import { PropertyGeneralDetailRepository } from "../../data/repository/propertyGeneralDetailRepository.js";
import { PropertyLocationRepository } from "../../data/repository/propertyLocationRepository.js";
import { DestinationMappingService } from "./destinationMappingService.js";
import { ListingReviewNotifier } from "./listingReviewNotifier.js";
import { PropertyPricingRepository } from "../../data/repository/propertyPricingRepository.js";
import { PropertyRuleRepository } from "../../data/repository/propertyRuleRepository.js";
import { PropertyTechnicalDetailRepository } from "../../data/repository/propertyTechnicalDetailRepository.js";
import { PropertyTypeRepository } from "../../data/repository/propertyTypeRepository.js";
import { PropertyImageRepository } from "../../data/repository/propertyImageRepository.js";
import { PropertyCalendarOverrideRepository } from "../../data/repository/propertyCalendarOverrideRepository.js";
import { PropertyExternalCalendarRepository } from "../../data/repository/propertyExternalCalendarRepository.js";
import { BookingRepository } from "../../data/repository/bookingRepository.js";
import { PropertyTestStatusRepository } from "../../data/repository/propertyTestStatusRepository.js";
import { PropertyDeletionRepository } from "../../data/repository/propertyDeletionRepository.js";
import { PropertyCancellationPolicyRepository } from "../../data/repository/propertyCancellationPolicyRepository.js";
import { PropertyLateCheckinRepository } from "../../data/repository/propertyLateCheckinRepository.js";
import { PropertyHouseRuleRepository } from "../../data/repository/propertyHouseRuleRepository.js";
import { PropertyCustomRuleRepository } from "../../data/repository/propertyCustomRuleRepository.js";
import { PropertyDraftRepository } from "../../data/repository/propertyDraftRepository.js";
import { DirectBookingWebsiteSiteRepository } from "../../data/repository/directBookingWebsiteSiteRepository.js";
import { DirectBookingWebsiteDomainRepository } from "../../data/repository/directBookingWebsiteDomainRepository.js";
import { StaticPageStore } from "../../data/repository/staticPageStore.js";
import { CloudFrontTenantRepository } from "../../data/repository/cloudFrontTenantRepository.js";
import { StaticPageWithdrawal } from "./staticPageWithdrawal.js";
import { WebsiteUnpublisher } from "./websiteUnpublisher.js";
import { DirectBookingWebsiteEventRepository } from "../../data/repository/directBookingWebsiteEventRepository.js";

import { DatabaseException } from "../../util/exception/DatabaseException.js";
import { NotFoundException } from "../../util/exception/NotFoundException.js";
import { Forbidden } from "../../util/exception/Forbidden.js";
import { ConflictException } from "../../util/exception/ConflictException.js";
import { TypeException } from "../../util/exception/TypeException.js";
import {
  CANCELLATION_POLICY_RULE_PREFIX,
  toCancellationPolicyRuleName,
} from "../../util/constant/cancellationPolicies.js";
import { ServiceUnavailableException } from "../../util/exception/ServiceUnavailableException.js";
import { ALLOWED_PROPERTY_TYPES } from "../../util/constant/propertyTypes.js";
import { geocodeAddress } from "../../util/geocoding.js";
import {
  HOST_REQUESTABLE_STATUSES,
  normalizePropertyStatus,
  PROPERTY_STATUS,
  SUBMITTABLE_FOR_REVIEW_STATUSES,
} from "../../util/propertyStatus.js";
import { decodeReviewQueueCursor, encodeReviewQueueCursor } from "../../util/reviewQueueCursor.js";
import { normalizeReviewQueueLimit } from "../../util/reviewQueueLimit.js";
import { isDsqlConflict } from "../../.shared/dsqlRetry.js";
import {
  AUTO_REGISTRATION_NUMBER_PATTERN,
  MAX_REGISTRATION_NUMBER_LENGTH,
  REGISTRATION_NUMBER_TAKEN_MESSAGE,
} from "../../util/constant/registrationNumber.js";
import {
  extractAvailableOverrideDateKeys,
  extractUnavailableOverrideDateKeys,
  normalizeBlockedDateKeys,
} from "../../util/calendarAvailability.js";


// Booking statuses whose guest may load the full property details. An allowlist on purpose: a
// status added later (or one we do not know, like "Refunded") stays blocked until it is added here.
const FULL_PROPERTY_ACCESS_BOOKING_STATUSES = new Set(["paid", "inquiry", "awaiting payment"]);
const normalizeBookingStatus = (status) => String(status || "").trim().toLowerCase();
const DRAFT_NUMERIC_FIELDS = ["capacity", "bedrooms", "bathrooms"];
const REVIEW_QUEUE_CARD_CHUNK_SIZE = 5;
const MAX_REJECTION_REASON_LENGTH = 500;


export class PropertyService {
  constructor(dynamoDbClient = new DynamoDBClient({}), systemManagerRepository = new SystemManagerRepository()) {
    this.propertyRepository = new PropertyRepository(systemManagerRepository);
    this.propertyAmenityRepository = new PropertyAmenityRepository(systemManagerRepository);
    this.propertyAvailabilityRepository = new PropertyAvailabilityRepository(systemManagerRepository);
    this.propertyAvailabilityRestrictionRepository = new PropertyAvailabilityRestrictionRepository(
      systemManagerRepository
    );
    this.propertyCheckInRepository = new PropertyCheckInRepository(systemManagerRepository);
    this.propertyGeneralDetailRepository = new PropertyGeneralDetailRepository(systemManagerRepository);
    this.propertyLocationRepository = new PropertyLocationRepository(systemManagerRepository);
    this.propertyPricingRepository = new PropertyPricingRepository(systemManagerRepository);
    this.propertyRuleRepository = new PropertyRuleRepository(systemManagerRepository);
    this.propertyTypeRepository = new PropertyTypeRepository(systemManagerRepository);
    this.propertyImageRepository = new PropertyImageRepository(systemManagerRepository);
    this.propertyCalendarOverrideRepository = new PropertyCalendarOverrideRepository(systemManagerRepository);
    this.propertyExternalCalendarRepository = new PropertyExternalCalendarRepository(systemManagerRepository);
    this.propertyTechnicalDetailRepository = new PropertyTechnicalDetailRepository(systemManagerRepository);
    this.bookingRepository = new BookingRepository(systemManagerRepository);
    this.propertyTestStatusRepository = new PropertyTestStatusRepository(systemManagerRepository);
    this.propertyDeletionRepository = new PropertyDeletionRepository(systemManagerRepository);
    this.propertyCancellationPolicyRepository = new PropertyCancellationPolicyRepository(systemManagerRepository);
    this.propertyLateCheckinRepository = new PropertyLateCheckinRepository(systemManagerRepository);
    this.propertyHouseRuleRepository = new PropertyHouseRuleRepository(systemManagerRepository);
    this.propertyCustomRuleRepository = new PropertyCustomRuleRepository(systemManagerRepository);
    this.propertyDraftRepository = new PropertyDraftRepository(systemManagerRepository);
    this.directBookingWebsiteSiteRepository = new DirectBookingWebsiteSiteRepository(systemManagerRepository);
    this.directBookingWebsiteDomainRepository = new DirectBookingWebsiteDomainRepository(systemManagerRepository);
    this.directBookingWebsiteEventRepository = new DirectBookingWebsiteEventRepository(systemManagerRepository);
    this.websiteUnpublisher = new WebsiteUnpublisher({
      siteRepository: this.directBookingWebsiteSiteRepository,
      domainRepository: this.directBookingWebsiteDomainRepository,
      eventRepository: this.directBookingWebsiteEventRepository,
    });
    this.destinationMappingService = new DestinationMappingService();
    this.listingReviewNotifier = new ListingReviewNotifier();
  }

  createStaticPageWithdrawal() {
    return new StaticPageWithdrawal({
      pageStore: new StaticPageStore(),
      tenantRepository: new CloudFrontTenantRepository(),
      domainRepository: this.directBookingWebsiteDomainRepository,
    });
  }

  async withdrawWebsitePage(propertyId, hostId) {
    const site = await this.directBookingWebsiteSiteRepository.getSiteByPropertyIdAndHostId(propertyId, hostId);
    if (!site) {
      return;
    }
    try {
      const {
        invalidationErrors,
        redirectErrors = [],
        sitePageErrors = [],
      } = await this.createStaticPageWithdrawal().withdrawSite(site.id);
      [...invalidationErrors, ...redirectErrors, ...sitePageErrors].forEach((failure) => {
        console.error(`[StaticPage] withdrawing site ${site.id} left a failure:`, failure);
      });
    } catch (error) {
      console.error(`[StaticPage] withdrawing the page of site ${site.id} failed; the listing was not deleted.`, error);
      throw new ServiceUnavailableException(
        "The website of this listing could not be taken offline, so the listing was not deleted. Please try again in a few minutes."
      );
    }
  }

  async takeDownWebsiteUnlessActive(propertyId, nextStatus, { statusWritten = false } = {}) {
    if (nextStatus === "ACTIVE") {
      return;
    }
    try {
      const site = await this.directBookingWebsiteSiteRepository.getSiteByPropertyId(propertyId);
      if (site?.status !== "PUBLISHED") {
        return;
      }
      await this.websiteUnpublisher.takeDown({
        site,
        hostId: site.hostId,
        propertyId,
        reason: "property_not_active",
      });
    } catch (error) {
      console.error(
        `[Website] taking the site of property ${propertyId} offline failed; its status ${statusWritten ? "was already changed" : "was not changed"}.`,
        error
      );
      throw new ServiceUnavailableException(
        statusWritten
          ? "The listing status was changed, but its website could not be taken offline yet."
          : "The website of this listing could not be taken offline, so the listing status was not changed. Please try again in a few minutes."
      );
    }
  }

  // A listing is saved in one transaction: either every row exists afterwards or none does.
  //
  //   before   warm probes -> geocode -> upload images     (slow or external, so never inside the transaction)
  //   inside   property, type, location, details, pricing, check-in, availability,
  //            restrictions, amenities, rules, test status, technical details, images
  //   after    destination mapping                          (best effort, needs the committed location row)
  //
  // The writes are sequential on purpose. A transaction is one connection, so Promise.all would
  // gain no speed, and on the first failure it would roll back while sibling writes are still running.
  // withDsqlRetry may run the transaction callback again after a commit conflict: everything the
  // callback uses (coordinates, uploaded keys, ids) is therefore fixed before the transaction opens.
  async create(property, { skipImages = false } = {}) {
    const location = property.propertyLocation;
    const images = skipImages ? [] : property.propertyImages;

    await this.warmCreateProbes();
    const coordinates = await geocodeAddress(location);
    const uploadedKeys = await this.uploadImages(images);

    try {
      await this.propertyRepository.withTransaction(async (manager) => {
        await this.createBasePropertyInfo(property.property, manager);
        await this.createPropertyType(property.propertyType, manager);
        await this.createLocationInTransaction(location, manager, coordinates);
        await this.createGeneralDetail(property.propertyGeneralDetails, manager);
        await this.createPricing(property.propertyPricing, manager);
        await this.createCheckIn(property.propertyCheckIn, manager);
        await this.createAvailability(property.propertyAvailabilities, manager);
        await this.createAvailabilityRestrictions(property.propertyAvailabilityRestrictions, manager);
        await this.createAmenities(property.propertyAmenities, manager);
        await this.createRules(property.propertyRules, manager);
        await this.createPropertyTestStatus(property.propertyTestStatus, manager);
        if (property.propertyType.property_type === "Boat" || property.propertyType.property_type === "Camper") {
          await this.createTechnicalDetails(property.propertyTechnicalDetails, manager);
        }
        if (!skipImages) {
          await this.createImages(images, manager, uploadedKeys);
        }
      });
    } catch (error) {
      if (isDsqlConflict(error)) {
        const unavailable = new ServiceUnavailableException("The listing could not be saved right now. Please try again.");
        unavailable.cause = error;
        throw unavailable;
      }
      throw error;
    }

    await this.destinationMappingService.mapPropertyLocationSafely(location.property_id);
  }

  // A probe that fails inside a transaction aborts it, so every probe is answered and cached first.
  async warmCreateProbes() {
    await this.propertyRuleRepository.warmProbes();
    await this.propertyPricingRepository.warmProbes();
  }

  // Objects uploaded here stay in S3 if the transaction later fails. Cleaning them up is a known follow-up.
  async uploadImages(images) {
    const uploadedKeys = [];
    for (const image of images) {
      uploadedKeys.push(await this.propertyImageRepository.uploadImageToS3(image.image, image.property_id));
    }
    return uploadedKeys;
  }

  // A host can never write ACTIVE. Asking for it submits the property for review; an
  // approved or already submitted property is left exactly as it is.
  async requestHostStatusChange(propertyId, requestedStatus, { metadata = {}, actorId } = {}) {
    const status = normalizePropertyStatus(requestedStatus) || PROPERTY_STATUS.ACTIVE;
    if (!HOST_REQUESTABLE_STATUSES.includes(status)) {
      throw new TypeException("Invalid property status.");
    }

    if (status !== PROPERTY_STATUS.ACTIVE) {
      return await this.updatePropertyStatus(propertyId, status, metadata);
    }

    await this.transitionWithEvent(propertyId, {
      fromStatuses: SUBMITTABLE_FOR_REVIEW_STATUSES,
      toStatus: PROPERTY_STATUS.PENDING_REVIEW,
      action: "SUBMITTED",
      actorId,
    });
    const property = await this.getBasePropertyInfo(propertyId);
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }
    return property;
  }

  async approveProperty(propertyId, { actorId, expectedUpdatedAt } = {}) {
    return await this.reviewPendingProperty(propertyId, {
      toStatus: PROPERTY_STATUS.ACTIVE,
      action: "APPROVED",
      actorId,
      expectedUpdatedAt,
    });
  }

  async rejectProperty(propertyId, { actorId, reason, expectedUpdatedAt } = {}) {
    return await this.reviewPendingProperty(propertyId, {
      toStatus: PROPERTY_STATUS.REJECTED,
      action: "REJECTED",
      actorId,
      expectedUpdatedAt,
      reason: this.normalizeRejectionReason(reason),
    });
  }

  normalizeRejectionReason(reason) {
    const trimmed = typeof reason === "string" ? reason.trim() : "";
    if (trimmed.length < 1 || trimmed.length > MAX_REJECTION_REASON_LENGTH) {
      throw new TypeException(`A rejection reason of 1 to ${MAX_REJECTION_REASON_LENGTH} characters is required.`);
    }
    return trimmed;
  }

  async transitionWithEvent(propertyId, transition) {
    try {
      return await this.propertyRepository.transitionStatusWithEvent(propertyId, transition);
    } catch (error) {
      if (isDsqlConflict(error)) {
        const unavailable = new ServiceUnavailableException("The property is being changed right now. Please try again.");
        unavailable.cause = error;
        throw unavailable;
      }
      throw error;
    }
  }

  async reviewPendingProperty(propertyId, transition) {
    const result = await this.transitionWithEvent(propertyId, {
      ...transition,
      fromStatuses: [PROPERTY_STATUS.PENDING_REVIEW],
    });
    if (result.outcome === "not_found") {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }
    if (result.outcome === "wrong_status") {
      throw new ConflictException(
        `Property ${propertyId} is ${result.currentStatus}; only a ${PROPERTY_STATUS.PENDING_REVIEW} property can be reviewed.`,
        "wrong_status"
      );
    }
    if (result.outcome === "stale") {
      throw new ConflictException(
        `Property ${propertyId} changed after it was loaded for review. Reload it and review it again.`,
        "stale_review"
      );
    }
    const property = await this.getBasePropertyInfo(propertyId);
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }
    await this.listingReviewNotifier.notifyDecision({
      hostId: property.hostId,
      propertyId,
      title: property.title,
      outcome: transition.action,
      reason: transition.reason,
    });
    return property;
  }

  async updatePropertyStatus(propertyId, nextStatus, metadata = {}) {
    // Unconditional write, so it must never be able to set ACTIVE: going live is approveProperty only.
    const allowedStatuses = new Set([PROPERTY_STATUS.INACTIVE, PROPERTY_STATUS.ARCHIVED]);
    const normalizedStatus = String(nextStatus || "").toUpperCase();
    if (!allowedStatuses.has(normalizedStatus)) {
      throw new DatabaseException("Invalid property status update.");
    }

    const property = await this.getBasePropertyInfo(propertyId);
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }

    if (property.status === normalizedStatus) {
      return property;
    }

    await this.takeDownWebsiteUnlessActive(propertyId, normalizedStatus);
    await this.propertyRepository.updatePropertyStatus(propertyId, normalizedStatus, metadata);
    await this.takeDownWebsiteUnlessActive(propertyId, normalizedStatus, { statusWritten: true });
    const updatedProperty = await this.getBasePropertyInfo(propertyId);
    if (updatedProperty?.status !== normalizedStatus) {
      throw new DatabaseException("Property status update was not completed.");
    }
    return updatedProperty;
  }

  normalizeRegistrationNumber(registrationNumber) {
    if (typeof registrationNumber !== "string") {
      throw new TypeException("Registration number must be a string.");
    }
    const normalized = registrationNumber.trim();
    if (!normalized) {
      throw new TypeException("Registration number is required.");
    }
    if (AUTO_REGISTRATION_NUMBER_PATTERN.test(normalized)) {
      throw new TypeException("Registration number cannot be the automatically generated placeholder.");
    }
    if (normalized.length > MAX_REGISTRATION_NUMBER_LENGTH) {
      throw new TypeException(`Registration number cannot be longer than ${MAX_REGISTRATION_NUMBER_LENGTH} characters.`);
    }
    return normalized;
  }

  async updateRegistrationNumber(propertyId, registrationNumber) {
    const normalizedRegistrationNumber = this.normalizeRegistrationNumber(registrationNumber);

    const property = await this.getBasePropertyInfo(propertyId);
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }

    const isUsedByAnotherProperty = await this.propertyRepository.isRegistrationNumberUsedByAnotherProperty(
      normalizedRegistrationNumber,
      propertyId
    );
    if (isUsedByAnotherProperty) {
      throw new ConflictException(REGISTRATION_NUMBER_TAKEN_MESSAGE);
    }

    const updatedProperty = await this.propertyRepository.updateRegistrationNumber(
      propertyId,
      normalizedRegistrationNumber
    );
    if (!updatedProperty) {
      throw new DatabaseException("Registration number update was not completed.");
    }

    return { propertyId, registrationNumber: updatedProperty.registrationNumber };
  }

  async getDraft(propertyId) {
    const draft = await this.propertyDraftRepository.getDraftById(propertyId);
    if (!draft) {
      throw new NotFoundException(`Property draft ${propertyId} not found.`);
    }
    return this.mapDraft(draft);
  }

  async updateDraft(propertyId, fields) {
    const draft = await this.propertyDraftRepository.getDraftById(propertyId);
    if (!draft) {
      throw new NotFoundException(`Property draft ${propertyId} not found.`);
    }
    const validatedFields = this.validateDraftContent(fields);
    await this.propertyDraftRepository.updateDraftContent(propertyId, validatedFields);
  }

  validateDraftContent(fields = {}) {
    const name = typeof fields.name === "string" ? fields.name.trim() : "";
    if (!name) {
      throw new Error("Draft name is required.");
    }

    const addressLine = typeof fields.addressLine === "string" ? fields.addressLine.trim() : "";
    if (!addressLine) {
      throw new Error("Draft addressLine is required.");
    }

    const validatedFields = { name, addressLine };

    for (const field of DRAFT_NUMERIC_FIELDS) {
      if (fields[field] === undefined) continue;
      const value = Number(fields[field]);
      if (!Number.isInteger(value) || value <= 0) {
        throw new Error(`Draft ${field} must be a number greater than 0.`);
      }
      validatedFields[field] = value;
    }

    if (fields.propertyType !== undefined) {
      if (!ALLOWED_PROPERTY_TYPES.includes(fields.propertyType)) {
        throw new Error(`Draft propertyType must be one of: ${ALLOWED_PROPERTY_TYPES.join(", ")}.`);
      }
      validatedFields.propertyType = fields.propertyType;
    }

    return validatedFields;
  }

  mapDraft(draft) {
    return {
      propertyId: draft.property_id,
      hostId: draft.host_id,
      createdAt: Number(draft.created_at),
      lastActivityAt: Number(draft.last_activity_at),
      name: draft.name ?? null,
      addressLine: draft.address_line ?? null,
      propertyType: draft.property_type ?? null,
      capacity: draft.capacity ?? null,
      bedrooms: draft.bedrooms ?? null,
      bathrooms: draft.bathrooms ?? null,
      status: draft.status,
    };
  }

  async updatePropertyOverview(propertyId, title, description, subtitle = undefined, updates = {}) {
    const property = await this.getBasePropertyInfo(propertyId);
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }
    const resolvedSubtitle = typeof subtitle === "string" ? subtitle : property.subtitle;
    const updatedProperty = await this.propertyRepository.updatePropertyOverview(
      propertyId,
      title,
      resolvedSubtitle,
      description,
      updates?.bookingType
    );
    if (!updatedProperty) {
      throw new DatabaseException("Something went wrong while updating the property overview.");
    }

    if (updates?.capacity) {
      await this.updateCapacity(propertyId, updates.capacity);
    }

    if (updates?.location) {
      await this.updateLocation(propertyId, updates.location);
    }

    if (updates?.pricing) {
      await this.updatePricing(propertyId, updates.pricing);
    }

    if (updates?.availabilityRestrictions) {
      await this.updateAvailabilityRestrictions(propertyId, updates.availabilityRestrictions);
    }

    if (updates?.amenities) {
      await this.updateAmenities(propertyId, updates.amenities);
    }

    if (updates?.rules) {
      const rulesToSave = updates.cancellationPolicy
        ? updates.rules.filter((rule) => !String(rule?.rule || "").trim().startsWith(CANCELLATION_POLICY_RULE_PREFIX))
        : updates.rules;
      await this.updateRules(propertyId, rulesToSave);
    }

    if (updates?.checkIn) {
      await this.updateCheckIn(propertyId, updates.checkIn);
    }

    if (updates?.cancellationPolicy) {
      await this.updateCancellationPolicy(propertyId, updates.cancellationPolicy);
    }

    if (updates?.lateCheckin) {
      await this.updateLateCheckin(propertyId, updates.lateCheckin);
    }

    if (updates?.houseRules) {
      await this.updateHouseRules(propertyId, updates.houseRules);
    }

    if (updates?.customRules) {
      await this.updateCustomRules(propertyId, updates.customRules);
    }

    return updatedProperty;
  }

  // Attach amenities to a page of cards with a single batched query.
  // Fault-isolated: any failure degrades to empty amenities so it can never
  // take down the listing endpoints (per-property lookups previously did).
  async attachAmenities(cards) {
    try {
      const ids = cards.map((card) => card?.property?.id).filter(Boolean);
      if (ids.length === 0) return cards;

      const rows = await this.propertyAmenityRepository.getAmenitiesByPropertyIds(ids);
      const byProperty = new Map();
      for (const row of rows) {
        if (!byProperty.has(row.property_id)) byProperty.set(row.property_id, []);
        byProperty.get(row.property_id).push(row);
      }
      for (const card of cards) {
        card.propertyAmenities = byProperty.get(card?.property?.id) ?? [];
      }
    } catch (error) {
      console.error("Failed to attach amenities to property cards:", error);
      for (const card of cards) {
        card.propertyAmenities = card.propertyAmenities ?? [];
      }
    }
    return cards;
  }

  async getActivePropertyCards(lastEvaluatedKey) {
    const propertyIdentifiers = await this.propertyRepository.getActiveProperties(lastEvaluatedKey);
    const properties = await Promise.all(
      propertyIdentifiers.identifiers.map(async (property) => await this.getCardPropertyAttributes(property))
    );
    await this.attachAmenities(properties);
    return {
      properties: properties,
      lastEvaluatedKey: propertyIdentifiers.lastEvaluatedKey,
    };
  }

  async getPricingSavingConfig() {
    return {
      domitsCommissionRate: 0.10,
      comparisonCommissionRate: 0.155,
      comparisonPlatformLabel: "other sites",
    };
  }

  async getActivePropertyCardsByType(type) {
    const propertyIdentifiers = await this.propertyRepository.getActivePropertiesByType(type);
    const properties = await Promise.all(
      propertyIdentifiers.map(async (property) => await this.getCardPropertyAttributes(property))
    );
    return await this.attachAmenities(properties);
  }

  async getActivePropertyCardsByCountry(country, lastEvaluatedKey) {
    let countryParam;
    if (country.split(" ").length > 1) {
      const words = country.trim().split(" ");
      const capitalizedWords = words.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
      countryParam = capitalizedWords.join(" ");
    } else {
      countryParam = country.charAt(0).toUpperCase() + country.slice(1).toLowerCase();
    }
    const propertyIdentifiers = await this.propertyLocationRepository.getActivePropertiesByCountry(
      countryParam,
      lastEvaluatedKey
    );
    const properties = await Promise.all(
      propertyIdentifiers.identifiers.map(async (property) => await this.getCardPropertyAttributes(property))
    );
    await this.attachAmenities(properties);
    return {
      properties: properties,
      lastEvaluatedKey: propertyIdentifiers.lastEvaluatedKey,
    };
  }

  async getFullActivePropertyById(propertyId) {
    const basePropertyInfo = await this.getBasePropertyInfo(propertyId);
    if (basePropertyInfo?.status !== "ACTIVE") {
      throw new NotFoundException(`Property ${propertyId} not found or inactive.`);
    }
    return await this.getFullPropertyAttributes(propertyId, { includeCalendarAvailability: true });
  }

  async getFullPropertyByIdAsHost(propertyId) {
    const basePropertyInfo = await this.getBasePropertyInfo(propertyId);
    if (!basePropertyInfo) {
      throw new NotFoundException(`Property ${propertyId} not found or inactive.`);
    }
    const property = await this.getFullPropertyAttributesWithFullLocation(propertyId, {
      includeCalendarAvailability: true,
    });
    const latestRejection =
      basePropertyInfo.status === PROPERTY_STATUS.REJECTED ? await this.getLatestRejection(propertyId) : null;
    // Added here and not in the shared full location: that one also feeds the guest with a booking and the
    // website snapshot, which must never hold the exact point. This route is behind the owner and co-host check.
    const exactCoordinates = await this.getExactLocationCoordinates(propertyId);
    const location = property.location ? { ...property.location, ...exactCoordinates } : property.location;
    return { ...property, location, latestRejection };
  }

  async getLatestRejection(propertyId) {
    const rejection = await this.propertyRepository.getLatestRejection(propertyId);
    return rejection ? { reason: rejection.reason, rejectedAt: rejection.createdAt } : null;
  }

  async getFullPropertyByBookingId(bookingId) {
    const booking = await this.bookingRepository.getBookingById(bookingId);
    if (!FULL_PROPERTY_ACCESS_BOOKING_STATUSES.has(normalizeBookingStatus(booking.status))) {
      throw new Forbidden("Full property details are not available for this booking.");
    }
    const basePropertyInfo = await this.getBasePropertyInfo(booking.property_id);
    if (!basePropertyInfo) {
      throw new NotFoundException(`Property ${booking.property_id} not found or inactive.`);
    }
    return await this.getFullPropertyAttributesWithFullLocation(basePropertyInfo.id);
  }

  async getReviewQueue({ cursor, limit } = {}) {
    const hasCursor = typeof cursor === "string" ? cursor.trim() !== "" : cursor !== undefined && cursor !== null;
    const after = hasCursor ? decodeReviewQueueCursor(cursor) : undefined;
    const page = await this.propertyRepository.getPropertiesByStatusOldestFirst(PROPERTY_STATUS.PENDING_REVIEW, {
      after,
      limit: normalizeReviewQueueLimit(limit),
    });
    const properties = await this.buildReviewQueueCards(page.identifiers);
    return {
      properties,
      nextCursor: page.hasMore ? encodeReviewQueueCursor(page.lastKey) : null,
    };
  }

  async buildReviewQueueCards(propertyIds) {
    const cards = [];
    for (let start = 0; start < propertyIds.length; start += REVIEW_QUEUE_CARD_CHUNK_SIZE) {
      const chunk = propertyIds.slice(start, start + REVIEW_QUEUE_CARD_CHUNK_SIZE);
      const chunkCards = await Promise.all(chunk.map((propertyId) => this.getReviewQueueCardOrNull(propertyId)));
      cards.push(...chunkCards.filter(Boolean));
    }
    return cards;
  }

  async getReviewQueueCardOrNull(propertyId) {
    try {
      const card = await this.getCardPropertyAttributes(propertyId);
      return card.property.status === PROPERTY_STATUS.PENDING_REVIEW ? card : null;
    } catch (error) {
      if (error instanceof NotFoundException && !(await this.getBasePropertyInfo(propertyId))) {
        return null;
      }
      throw error;
    }
  }

  async getFullPropertyForReview(propertyId) {
    const basePropertyInfo = await this.getBasePropertyInfo(propertyId);
    if (!basePropertyInfo) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }
    const [full, history] = await Promise.all([
      this.getFullPropertyAttributesWithFullLocation(propertyId),
      this.propertyRepository.getModerationEventsByPropertyId(propertyId),
    ]);
    return { ...full, history };
  }

  async getFullPropertiesByHostId(hostId) {
    const propertyIdentifiers = await this.propertyRepository.getPropertiesByHostId(hostId);
    return await Promise.all(propertyIdentifiers.map(async (property) => this.getFullPropertyAttributes(property)));
  }

  async getActivePropertyCardsByHostId(hostId) {
    const propertyIdentifiers = await this.propertyRepository.getActivePropertiesByHostId(hostId);
    const properties = await Promise.all(
      propertyIdentifiers.map(async (property) => await this.getCardPropertyAttributes(property))
    );
    return await this.attachAmenities(properties);
  }

  async getActivePropertyCardById(propertyId) {
    const basePropertyInfo = await this.getBasePropertyInfo(propertyId);
    if (basePropertyInfo?.status !== "ACTIVE") {
      throw new NotFoundException(`Property ${propertyId} not found or inactive.`);
    }
    const card = await this.getCardPropertyAttributes(propertyId);
    await this.attachAmenities([card]);
    return card;
  }

  async getCardPropertyAttributes(propertyId) {
    const [basePropertyInfo, generalDetails, pricing, images, location, testStatus, propertyType] = await Promise.all([
      this.getBasePropertyInfo(propertyId),
      this.getGeneralDetails(propertyId),
      this.getPricing(propertyId),
      this.getImages(propertyId),
      this.getLocation(propertyId),
      this.getPropertyTestStatus(propertyId),
      this.getPropertyType(propertyId),
    ]);
    if (!basePropertyInfo) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }
    return {
      property: basePropertyInfo,
      propertyGeneralDetails: generalDetails,
      propertyPricing: pricing,
      propertyImages: images,
      propertyLocation: location,
      propertyTestStatus: testStatus,
      propertyType: propertyType,
    };
  }

  async getFullPropertyAttributes(propertyId, options = {}) {
    return this.getFullPropertyAttributesInternal(propertyId, false, options);
  }

  async getFullPropertyAttributesWithFullLocation(propertyId, options = {}) {
    return this.getFullPropertyAttributesInternal(propertyId, true, options);
  }

  async getFullPropertyAttributesInternal(propertyId, includeFullLocation, options = {}) {
    const { includeCalendarAvailability = false } = options;
    const [
      basePropertyInfo,
      amenities,
      availability,
      availabilityRestrictions,
      checkIn,
      generalDetails,
      images,
      location,
      pricing,
      rules,
      propertyType,
      propertyTestStatus,
      cancellationPolicy,
      lateCheckin,
      houseRules,
      customRules,
    ] = await Promise.all([
      this.getBasePropertyInfo(propertyId),
      this.getAmenities(propertyId),
      this.getAvailability(propertyId),
      this.getAvailabilityRestrictions(propertyId),
      this.getCheckIn(propertyId),
      this.getGeneralDetails(propertyId),
      this.getImages(propertyId),
      includeFullLocation ? this.getFullLocation(propertyId) : this.getLocation(propertyId),
      this.getPricing(propertyId),
      this.getRules(propertyId),
      this.getPropertyType(propertyId),
      this.getPropertyTestStatus(propertyId),
      this.getCancellationPolicy(propertyId),
      this.getLateCheckin(propertyId),
      this.getHouseRules(propertyId),
      this.getCustomRules(propertyId),
    ]);
    const resolvedCheckIn = checkIn || this.buildCheckInFromRules(propertyId, rules);
    const technicalDetails =
      propertyType?.property_type === "Boat" || propertyType?.property_type === "Camper"
        ? await this.getTechnicalDetails(propertyId)
        : null;
    const response = {
      property: basePropertyInfo,
      amenities: amenities,
      availability: availability,
      availabilityRestrictions: availabilityRestrictions,
      checkIn: resolvedCheckIn,
      cancellationPolicy: cancellationPolicy,
      lateCheckin: lateCheckin,
      houseRules: houseRules,
      customRules: customRules,
      generalDetails: generalDetails,
      images: images,
      location: location,
      pricing: pricing,
      rules: rules,
      propertyType: propertyType,
      technicalDetails: technicalDetails,
      propertyTestStatus: propertyTestStatus,
    };
    if (includeCalendarAvailability) {
      response.calendarAvailability = await this.getPublicCalendarAvailability(propertyId);
    }
    return response;
  }

  async getPublicCalendarAvailability(propertyId) {
    const [availabilitySnapshot, calendarOverrides, blockedBookingDateKeys] = await Promise.all([
      this.propertyExternalCalendarRepository.getAvailabilitySnapshotByPropertyId(propertyId),
      this.propertyCalendarOverrideRepository.getOverridesByPropertyId(propertyId).catch(() => []),
      this.bookingRepository.getBlockedDateKeysByPropertyId(propertyId).catch(() => []),
    ]);
    const unavailableDateKeys = Array.from(
      new Set([
        ...extractUnavailableOverrideDateKeys(calendarOverrides),
        ...normalizeBlockedDateKeys(blockedBookingDateKeys),
      ])
    ).sort((leftDateKey, rightDateKey) => leftDateKey.localeCompare(rightDateKey));

    return {
      externalBlockedDates: Array.isArray(availabilitySnapshot?.externalBlockedDates)
        ? availabilitySnapshot.externalBlockedDates
        : [],
      availableDateKeys: extractAvailableOverrideDateKeys(calendarOverrides),
      unavailableDateKeys,
      hasExternalCalendarSync: availabilitySnapshot?.hasExternalCalendarSync === true,
      syncedSourceCount: Math.max(0, Number(availabilitySnapshot?.syncedSourceCount || 0)),
      lastSyncAt: Number(availabilitySnapshot?.lastSyncAt || 0) || null,
      syncSources: Array.isArray(availabilitySnapshot?.syncSources) ? availabilitySnapshot.syncSources : [],
    };
  }

  async validatePropertyType(type) {
    const propertyType = await this.propertyTypeRepository.getPropertyTypeById(type);
    if (!propertyType) {
      throw new NotFoundException(`Property type ${type} not found.`);
    }
    return propertyType;
  }

  async createBasePropertyInfo(property, transactionManager = null) {
    const result = await this.propertyRepository.create(property, transactionManager);
    if (!result) {
      throw new DatabaseException(`Failed to register property.`);
    }
  }

  async getBasePropertyInfo(property) {
    return await this.propertyRepository.getPropertyById(property);
  }

  async createAmenities(amenities, transactionManager = null) {
    for (const amenity of amenities) {
      const result = await this.propertyAmenityRepository.create(amenity, transactionManager);
      if (!result) {
        throw new DatabaseException(`Failed to register ${amenity.amenityId} to property.`);
      }
    }
  }

  async getAmenities(property) {
    return await this.propertyAmenityRepository.getAmenitiesByPropertyId(property);
  }

  async updateAmenities(propertyId, amenityIds) {
    await this.propertyAmenityRepository.replaceAmenitiesByPropertyId(propertyId, amenityIds);
  }

  async createAvailability(availabilities, transactionManager = null) {
    const availabilityList = Array.isArray(availabilities) ? availabilities : [];
    for (const availability of availabilityList) {
      const result = await this.propertyAvailabilityRepository.create(availability, transactionManager);
      if (!result) {
        throw new DatabaseException(`Failed to register property availability.`);
      }
    }
  }

  async getAvailability(property) {
    return await this.propertyAvailabilityRepository.getAvailabilityByPropertyId(property);
  }

  async createAvailabilityRestrictions(restrictions, transactionManager = null) {
    for (const restriction of restrictions) {
      const result = await this.propertyAvailabilityRestrictionRepository.create(restriction, transactionManager);
      if (!result) {
        throw new DatabaseException(`Failed to register ${restriction.restriction} to property.`);
      }
    }
  }

  async getAvailabilityRestrictions(property) {
    return await this.propertyAvailabilityRestrictionRepository.getAvailabilityRestrictionsByPropertyId(property);
  }

  async createCheckIn(timeslots, transactionManager = null) {
    const result = await this.propertyCheckInRepository.create(timeslots, transactionManager);
    if (!result) {
      throw new DatabaseException(`Failed to register check in timeslots.`);
    }
  }

  async getCheckIn(property) {
    return await this.propertyCheckInRepository.getPropertyCheckInTimeslotsByPropertyId(property);
  }

  async updateCheckIn(propertyId, checkIn) {
    const result = await this.propertyCheckInRepository.upsertPropertyCheckInByPropertyId(propertyId, checkIn);
    if (!result) {
      throw new DatabaseException("Failed to update property check-in settings.");
    }
    return result;
  }

  async createGeneralDetail(details, transactionManager = null) {
    for (const detail of details) {
      const result = await this.propertyGeneralDetailRepository.create(detail, transactionManager);
      if (!result) {
        throw new DatabaseException(`Failed to register ${detail.detail} to property.`);
      }
    }
  }

  async getGeneralDetails(property) {
    return await this.propertyGeneralDetailRepository.getPropertyGeneralDetailsByPropertyId(property);
  }

  async updateCapacity(propertyId, capacity) {
    const detailUpdates = [
      { detail: "Guests", value: capacity.guests },
      { detail: "Bedrooms", value: capacity.bedrooms },
      { detail: "Beds", value: capacity.beds },
      { detail: "Bathrooms", value: capacity.bathrooms },
    ].filter((item) => item.value !== undefined);

    if (typeof capacity.spaceType === "string" && capacity.spaceType.trim()) {
      await this.propertyTypeRepository.updatePropertySpaceTypeByPropertyId(propertyId, capacity.spaceType.trim());
    }

    if (detailUpdates.length > 0) {
      await this.propertyGeneralDetailRepository.upsertPropertyGeneralDetailsByPropertyId(propertyId, detailUpdates);
    }
  }

  async createLocation(location) {
    this.requireSavedLocation(await this.propertyLocationRepository.create(location));
    await this.destinationMappingService.mapPropertyLocationSafely(location.property_id);
  }

  // Inside the create transaction: no geocoding call, and no destination mapping, which runs on
  // its own connection and could not see the uncommitted row.
  async createLocationInTransaction(location, transactionManager, coordinates) {
    this.requireSavedLocation(await this.propertyLocationRepository.create(location, transactionManager, { coordinates }));
  }

  requireSavedLocation(result) {
    if (!result) {
      throw new DatabaseException(`Failed to register property location.`);
    }
  }

  async updateLocation(propertyId, location) {
    // A listing can exist without a location row (shown as "Unknown city"); an update would then
    // change nothing and fail, so the first save creates the location instead.
    const existing = await this.propertyLocationRepository.getPropertyLocationById(propertyId);
    if (!existing) {
      return this.createLocation({ ...location, property_id: propertyId });
    }

    const result = await this.propertyLocationRepository.updatePropertyLocationById(propertyId, location);
    if (!result) {
      throw new DatabaseException("Failed to update property location.");
    }
    await this.destinationMappingService.mapPropertyLocationSafely(propertyId);
  }

  async getLocation(property) {
    return await this.propertyLocationRepository.getPropertyLocationById(property);
  }

  async getFullLocation(property) {
    return await this.propertyLocationRepository.getFullPropertyLocationById(property);
  }

  async getExactLocationCoordinates(propertyId) {
    return await this.propertyLocationRepository.getExactCoordinatesById(propertyId);
  }

  async createPricing(pricing, transactionManager = null) {
    const result = await this.propertyPricingRepository.create(pricing, transactionManager);
    if (!result) {
      throw new DatabaseException(`Failed to register property pricing.`);
    }
  }

  async getPricing(property) {
    return await this.propertyPricingRepository.getPricingById(property);
  }

  async updatePricing(propertyId, pricing) {
    const result = await this.propertyPricingRepository.upsertPricingByPropertyId(propertyId, pricing);
    if (!result) {
      throw new DatabaseException("Failed to update property pricing.");
    }
    return result;
  }

  async updateAvailabilityRestrictions(propertyId, restrictions) {
    return await this.propertyAvailabilityRestrictionRepository.replaceRestrictionsByPropertyId(
      propertyId,
      restrictions
    );
  }

  async getPropertyCalendarOverrides(propertyId, range = {}) {
    return await this.propertyCalendarOverrideRepository.getOverridesByPropertyId(propertyId, range);
  }

  async updatePropertyCalendarOverrides(propertyId, overrides, range = {}, channexChanges = []) {
    return await this.propertyCalendarOverrideRepository.upsertOverridesByPropertyId(propertyId, overrides, range, channexChanges);
  }

  async createRules(rules, transactionManager = null) {
    for (const rule of rules) {
      const result = await this.propertyRuleRepository.create(rule, transactionManager);
      if (!result) {
        throw new DatabaseException(`Failed to register ${rule.rule} to property.`);
      }
    }
  }

  async getRules(property) {
    return await this.propertyRuleRepository.getRulesByPropertyId(property);
  }

  async updateRules(propertyId, rules) {
    await this.propertyRuleRepository.replaceRulesByPropertyId(propertyId, rules);
  }

  async getCheckInRules(propertyId) {
    const rules = await this.propertyRuleRepository.getRulesByPropertyId(propertyId);
    return this.buildCheckInFromRules(propertyId, rules);
  }

  buildCheckInFromRules(propertyId, rules) {
    if (!rules || rules.length === 0) return null;

    const checkInFrom = rules.find((r) => r.rule === "CheckInFrom");
    const checkInTill = rules.find((r) => r.rule === "CheckInTill");
    const checkOutFrom = rules.find((r) => r.rule === "CheckOutFrom");
    const checkOutTill = rules.find((r) => r.rule === "CheckOutTill");

    if (!checkInFrom && !checkInTill && !checkOutFrom && !checkOutTill) {
      return null;
    }

    return {
      property_id: propertyId,
      checkIn: {
        from: checkInFrom?.value || "09:00:00",
        till: checkInTill?.value || "18:00:00",
      },
      checkOut: {
        from: checkOutFrom?.value || "07:00:00",
        till: checkOutTill?.value || "08:00:00",
      },
    };
  }

  async #upsertPropertyRule(propertyId, ruleName, value) {
    await this.propertyRuleRepository.upsertRuleByPropertyId(propertyId, ruleName, value);
  }

  async updateCheckInTimeslotRule(propertyId, checkInData) {
    if (!checkInData || typeof checkInData !== "object") return;

    const rulesToUpdate = [
      { rule: "CheckInFrom", value: checkInData.checkIn?.from || "09:00:00" },
      { rule: "CheckInTill", value: checkInData.checkIn?.till || "18:00:00" },
      { rule: "CheckOutFrom", value: checkInData.checkOut?.from || "07:00:00" },
      { rule: "CheckOutTill", value: checkInData.checkOut?.till || "08:00:00" },
    ];

    for (const ruleUpdate of rulesToUpdate) {
      await this.#upsertPropertyRule(propertyId, ruleUpdate.rule, ruleUpdate.value);
    }
  }

  async getCancellationPolicy(propertyId) {
    const rules = await this.propertyRuleRepository.getRulesByPropertyId(propertyId);
    if (!rules || rules.length === 0) return null;

    const policyRule = rules.find(
      (r) =>
        r?.rule?.startsWith(CANCELLATION_POLICY_RULE_PREFIX) &&
        (r.value === true || String(r.value).trim().toLowerCase() === "true")
    );
    if (policyRule) {
      return { policy_type: policyRule.rule.replace(CANCELLATION_POLICY_RULE_PREFIX, ""), property_id: propertyId };
    }
    return null;
  }

  async updateCancellationPolicy(propertyId, policyType) {
    if (!policyType) return;

    const ruleName = toCancellationPolicyRuleName(policyType);
    if (!ruleName) {
      throw new TypeException("Unknown cancellation policy.");
    }
    await this.propertyRuleRepository.setActiveCancellationPolicy(propertyId, ruleName);
  }

  async getLateCheckin(propertyId) {
    const rules = await this.propertyRuleRepository.getRulesByPropertyId(propertyId);
    if (!rules || rules.length === 0) return null;

    const lateCheckinEnabled = rules.find((r) => r.rule === "LateCheckinEnabled");
    const lateCheckinTime = rules.find((r) => r.rule === "LateCheckinTime");
    const lateCheckoutEnabled = rules.find((r) => r.rule === "LateCheckoutEnabled");
    const lateCheckoutTime = rules.find((r) => r.rule === "LateCheckoutTime");

    if (lateCheckinEnabled || lateCheckinTime || lateCheckoutEnabled || lateCheckoutTime) {
      return {
        property_id: propertyId,
        late_checkin_enabled: lateCheckinEnabled?.value === true,
        late_checkin_time: lateCheckinTime?.value || "18:00:00",
        late_checkout_enabled: lateCheckoutEnabled?.value === true,
        late_checkout_time: lateCheckoutTime?.value || "10:00:00",
      };
    }
    return null;
  }

  async updateLateCheckin(propertyId, lateCheckinData) {
    if (!lateCheckinData || typeof lateCheckinData !== "object") return;

    const rulesToUpdate = [
      { rule: "LateCheckinEnabled", value: lateCheckinData.late_checkin_enabled === true },
      { rule: "LateCheckinTime", value: lateCheckinData.late_checkin_time || "18:00:00" },
      { rule: "LateCheckoutEnabled", value: lateCheckinData.late_checkout_enabled === true },
      { rule: "LateCheckoutTime", value: lateCheckinData.late_checkout_time || "10:00:00" },
    ];

    for (const ruleUpdate of rulesToUpdate) {
      await this.#upsertPropertyRule(propertyId, ruleUpdate.rule, ruleUpdate.value);
    }
  }

  async getHouseRules(propertyId) {
    const rules = await this.propertyRuleRepository.getRulesByPropertyId(propertyId);
    if (!rules || rules.length === 0) return {};

    const houseRuleNames = [
      "ChildrenAllowed",
      "SmokingAllowed",
      "PetsAllowed",
      "PartiesEventsAllowed",
      "QuietHoursStart",
    ];
    const houseRuleObj = {};

    for (const ruleName of houseRuleNames) {
      const rule = rules?.find((r) => r?.rule === ruleName);
      houseRuleObj[ruleName] = rule?.value === true;
    }

    return houseRuleObj;
  }

  async updateHouseRules(propertyId, houseRules) {
    if (!houseRules || typeof houseRules !== "object") return;

    const houseRuleNames = [
      "ChildrenAllowed",
      "SmokingAllowed",
      "PetsAllowed",
      "PartiesEventsAllowed",
      "QuietHoursStart",
    ];

    for (const ruleName of houseRuleNames) {
      const isEnabled = (houseRules?.[ruleName] ?? false) === true;
      await this.#upsertPropertyRule(propertyId, ruleName, isEnabled);
    }
  }

  async getCustomRules(propertyId) {
    return await this.propertyCustomRuleRepository.getCustomRulesByPropertyId(propertyId);
  }

  async updateCustomRules(propertyId, customRules) {
    return await this.propertyCustomRuleRepository.replaceCustomRulesByPropertyId(propertyId, customRules);
  }

  async createPropertyType(type, transactionManager = null) {
    const result = await this.propertyTypeRepository.create(type, transactionManager);
    if (!result) {
      throw new DatabaseException(`Failed to register property type.`);
    }
  }

  async createImages(images, transactionManager = null, uploadedKeys = []) {
    for (const [index, image] of images.entries()) {
      const result = await this.propertyImageRepository.create(image, transactionManager, {
        uploadedKey: uploadedKeys[index],
      });
      if (!result) {
        throw new DatabaseException(`Failed to register ${images.key} to property.`);
      }
    }
  }

  async getImages(property) {
    return await this.propertyImageRepository.getImagesByPropertyId(property);
  }

  async deleteImage(propertyId, imageId) {
    await this.propertyImageRepository.deleteImageByPropertyId(propertyId, imageId);
  }

  async deleteProperty(propertyId, options = {}) {
    const property = await this.getBasePropertyInfo(propertyId);
    if (!property) {
      throw new NotFoundException(`Property ${propertyId} not found.`);
    }

    const bookingCount = await this.propertyDeletionRepository.getBookingCountByPropertyId(propertyId);
    if (bookingCount > 0) {
      const normalizedReasons = Array.isArray(options.reasons)
        ? options.reasons.map((reason) => String(reason || "").trim()).filter(Boolean)
        : [];
      await this.updatePropertyStatus(propertyId, "ARCHIVED", {
        archivedBy: options.actorId || "",
        archiveReason: normalizedReasons.join(","),
      });
      return {
        result: "archived",
        propertyId,
        bookingCount,
      };
    }

    await this.withdrawWebsitePage(propertyId, options.actorId);
    await this.propertyImageRepository.deleteImagesByPropertyId(propertyId);
    await this.propertyDeletionRepository.deletePropertyById(propertyId);

    const deletedProperty = await this.getBasePropertyInfo(propertyId);
    if (deletedProperty) {
      throw new DatabaseException("Property deletion was not completed.");
    }

    return {
      result: "deleted",
      propertyId,
      bookingCount: 0,
    };
  }

  async createTechnicalDetails(details, transactionManager = null) {
    const result = await this.propertyTechnicalDetailRepository.create(details, transactionManager);
    if (!result) {
      throw new DatabaseException(`Failed to register technical details to property.`);
    }
  }

  async getTechnicalDetails(property) {
    return await this.propertyTechnicalDetailRepository.getTechnicalDetailsByPropertyId(property);
  }

  async getPropertyType(property) {
    return await this.propertyTypeRepository.getPropertyTypeByPropertyId(property);
  }

  async getPropertyTestStatus(property) {
    return await this.propertyTestStatusRepository.getPropertyTestStatusByPropertyId(property);
  }

  async createPropertyTestStatus(testStatus, transactionManager = null) {
    return await this.propertyTestStatusRepository.create(testStatus, transactionManager);
  }
}
