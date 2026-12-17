import { PropertyBuilder } from "../business/service/propertyBuilder.js";
import { PropertyService } from "../business/service/propertyService.js";
import { WebsiteQuoteService } from "../business/service/websiteQuoteService.js";
import { WebsiteCustomDomainService, isCustomDomainSyncable } from "../business/service/websiteCustomDomainService.js";
import { CloudFrontTenantRepository } from "../data/repository/cloudFrontTenantRepository.js";
import { AuthManager } from "../auth/authManager.js";
import { SystemManagerRepository } from "../data/repository/systemManagerRepository.js";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { PropertyImageRepository } from "../data/repository/propertyImageRepository.js";
import { PropertyDraftRepository } from "../data/repository/propertyDraftRepository.js";
import { DirectBookingWebsiteDraftRepository } from "../data/repository/directBookingWebsiteDraftRepository.js";
import { DirectBookingWebsiteEventRepository } from "../data/repository/directBookingWebsiteEventRepository.js";
import { DirectBookingWebsiteSiteRepository } from "../data/repository/directBookingWebsiteSiteRepository.js";
import { DirectBookingWebsiteDomainRepository } from "../data/repository/directBookingWebsiteDomainRepository.js";
import { StaticPageOutboxRepository } from "../data/repository/staticPageOutboxRepository.js";
import { StaticPageStore } from "../data/repository/staticPageStore.js";
import { StaticPageRenderer } from "../business/service/staticPageRenderer.js";
import { StaticPageWorker } from "../business/service/staticPageWorker.js";
import { StaticPageWithdrawal } from "../business/service/staticPageWithdrawal.js";
import { WebsiteUnpublisher } from "../business/service/websiteUnpublisher.js";
import { WebsiteCleanupService } from "../business/service/websiteCleanupService.js";
import { StaticPageReconciler } from "../business/service/staticPageReconciler.js";
import { DirectBookingWebsiteRatePlanService } from "../business/service/directBookingWebsiteRatePlanService.js";
import { WebsiteElitePageSettings } from "../business/service/websiteElitePageSettings.js";
import {
    SITE_PROPERTIES_OVERRIDE_KEY,
    findMainSitePropertySlug,
    listNewSitePropertyIds,
    listsOtherSiteProperty,
    withNormalizedSiteProperties,
} from "../business/service/websiteSiteProperties.js";
import {
    SITE_PROPERTY_LOAD_BATCH_SIZE,
    WebsiteSitePropertySnapshots,
} from "../business/service/websiteSitePropertySnapshots.js";
import { randomUUID } from "node:crypto";
import { PriceLabsCalendarNotifier } from "../business/service/priceLabsCalendarNotifier.js";
import { ARI_CHANGE_SOURCE, STOP_SELL_CHANGE } from "../.shared/channelManagement/utils/ariChangeConstants.js";

import responseHeaders from "../util/constant/responseHeader.json" with { type: "json" };
import { HOST_REQUESTABLE_STATUSES } from "../util/propertyStatus.js";
import { NotFoundException } from "../util/exception/NotFoundException.js";
import { Unauthorized } from "../util/exception/Unauthorized.js";
import { Forbidden } from "../util/exception/Forbidden.js";
import { TypeException } from "../util/exception/TypeException.js";
import { getLocationLimitError } from "../util/locationLimits.js";
import { WebsiteQuoteError, WEBSITE_QUOTE_ERROR_CODES } from "../util/exception/WebsiteQuoteError.js";
import { WebsitePublishConflictError } from "../util/exception/WebsitePublishConflictError.js";
import { WebsiteDeleteConflictError } from "../util/exception/WebsiteDeleteConflictError.js";
import { WebsitePublishNotAllowedError } from "../util/exception/WebsitePublishNotAllowedError.js";
import { WebsiteSitePropertyNotAllowedError } from "../util/exception/WebsiteSitePropertyNotAllowedError.js";
import {
    WEBSITE_CUSTOM_DOMAIN_ERROR_CODES,
    WebsiteCustomDomainError,
} from "../util/exception/WebsiteCustomDomainError.js";
import { toHostWebsiteDomainView, toPublicWebsiteDomainView } from "../util/websiteDomainView.js";
import { toPublicWebsiteSiteView } from "../util/websiteSiteView.js";
import {
    SITE_PROPERTY_CARDS_VIEW,
    toPublicWebsitePropertySnapshotView,
    toSitePropertyCards,
} from "../util/websitePropertySnapshotView.js";
import { toCancellationPolicyRuleName } from "../util/constant/cancellationPolicies.js";
import {
    WebsitePublicHostService,
    buildEmptyPublicWebsiteHost,
    servePublicWebsiteHostForSite,
} from "../business/service/websitePublicHostService.js";
import {
    getDirectBookingWebsiteFallbackDomainSuffix,
    isDirectBookingWebsiteFallbackDomain,
    isDirectBookingWebsiteFallbackRoutingActive,
    getDirectBookingWebsiteFallbackRoutingStatus,
    resolveDirectBookingWebsiteFallbackDomainStatus,
    resolveDirectBookingWebsiteRuntimeDomainStatus,
} from "../util/directBookingWebsiteRouting.js";

const SITE_PROPERTY_NOT_FOUND = Object.freeze({
    code: "site_property_not_found",
    message: "This property is not available.",
});
const draftResponseHeaders = {
    ...responseHeaders,
    "Cache-Control": "no-store, no-cache, must-revalidate",
    Pragma: "no-cache",
    Expires: "0",
};

const reviewReadResponseHeaders = { ...responseHeaders, "Cache-Control": "no-store" };

const WEBSITE_HOST_ANALYTICS_EVENT_TYPES = new Set([
    "WEBSITE_BUILD_STARTED",
    "WEBSITE_PREVIEW_READY",
    "WEBSITE_BUILD_SUCCEEDED",
    "WEBSITE_BUILD_FAILED",
    "WEBSITE_BUILD_FLOW_STARTED",
    "WEBSITE_BUILD_FLOW_ABANDONED",
]);

const WEBSITE_PUBLIC_ANALYTICS_EVENT_TYPES = new Set([
    "SITE_LCP_RECORDED",
]);

const WEBSITE_ANALYTICS_SURFACES = new Set(["preview", "live"]);
const WEBSITE_ANALYTICS_VIEWPORTS = new Set(["mobile", "tablet", "desktop"]);
const DIRECT_BOOKING_WEBSITE_PUBLIC_STATUSES = new Set(["DRAFT", "PREVIEW", "PUBLISHED", "SUSPENDED"]);

// String parameter (not SecureString): SystemManagerRepository reads with WithDecryption:false.
const DIRECT_BOOKING_WEBSITE_QUOTE_TOKEN_SECRET_PARAMETER =
    process.env.DIRECT_BOOKING_WEBSITE_QUOTE_TOKEN_SECRET_PARAMETER || "/direct-booking-website/quote-token-secret";

// Only genuine availability conflicts count as quote_conflicted in the KPI stream;
// validation 400s are guest input errors, not conflicts.
const PUBLIC_REVIEW_ERROR_CODES = new Set(["wrong_status", "stale_review"]);
const WEBSITE_QUOTE_CONFLICT_ERROR_CODES = new Set(["unavailable_dates", "stay_restriction_violation"]);
const WEBSITE_QUOTE_PROPERTY_NOT_FOUND_MESSAGE = "No property was found for this website.";
const WEBSITE_QUOTE_SLOW_MESSAGE = "Live pricing and availability could not be checked. Please try again.";
export const WEBSITE_QUOTE_BATCH_TIMEOUT_MS = 12000;
export const MAX_WEBSITE_QUOTE_PROPERTY_IDS = 12;
const isNonEmptyText = (value) => typeof value === "string" && value.trim() !== "";
const parseWebsiteQuotePropertyIds = (value) => {
    if (!Array.isArray(value) || value.length < 1 || value.length > MAX_WEBSITE_QUOTE_PROPERTY_IDS || !value.every(isNonEmptyText)) {
        return null;
    }
    const propertyIds = value.map((propertyId) => propertyId.trim());
    return new Set(propertyIds).size === propertyIds.length ? propertyIds : null;
};
const toWebsiteQuoteBatchEntry = (propertyId, response) => {
    const answer = JSON.parse(response.body);
    return response.statusCode === 200
        ? { propertyId, quote: answer }
        : { propertyId, error: { code: answer.error.code, message: answer.error.message } };
};
const otherQuotedPropertyFields = (site, quotedPropertyId) =>
    quotedPropertyId === site.propertyId ? {} : { propertyId: quotedPropertyId };
const websiteQuotePropertyNotFoundError = () =>
    new WebsiteQuoteError(WEBSITE_QUOTE_ERROR_CODES.PROPERTY_NOT_FOUND, WEBSITE_QUOTE_PROPERTY_NOT_FOUND_MESSAGE);
const websiteSitePropertiesUnreadableError = () =>
    new WebsiteQuoteError(WEBSITE_QUOTE_ERROR_CODES.PRICING_SERVICE_UNAVAILABLE, WEBSITE_QUOTE_SLOW_MESSAGE);
const publishedHouseRulesOf = (site, propertyId, servedOthers = new Map()) => {
    const listing = propertyId === site.propertyId ? site.publishedPropertySnapshot : servedOthers.get(propertyId);
    return { rules: listing?.rules, checkIn: listing?.checkIn };
};
const DIRECT_BOOKING_WEBSITE_DOMAIN_STATUSES = new Set(["PENDING", "VERIFIED", "ACTIVE", "FAILED", "DISABLED"]);
const DIRECT_BOOKING_WEBSITE_DOMAIN_TYPE_FALLBACK = "FALLBACK";
const DIRECT_BOOKING_WEBSITE_DOMAIN_TYPE_CUSTOM = "CUSTOM";
const CALENDAR_CHANGE_FIELD_GROUPS = Object.freeze({
    availability: ["isAvailable"],
    rates: ["nightlyPrice"],
    restrictions: ["stopSell", "closedToArrival", "closedToDeparture", "minStay", "maxStay"],
    [STOP_SELL_CHANGE]: ["stopSell"],
});

const cleanWebsiteText = (value) => String(value || "").replaceAll(/\s+/g, " ").trim();
const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isAsciiLowercaseLetter = (value) => value >= "a" && value <= "z";
const isAsciiDigit = (value) => value >= "0" && value <= "9";
const isAsciiLowercaseLetterOrDigit = (value) => isAsciiLowercaseLetter(value) || isAsciiDigit(value);
const trimRepeatedCharacterEdges = (value, character) => {
    let startIndex = 0;
    let endIndex = value.length;

    while (startIndex < endIndex && value[startIndex] === character) {
        startIndex += 1;
    }

    while (endIndex > startIndex && value[endIndex - 1] === character) {
        endIndex -= 1;
    }

    return value.slice(startIndex, endIndex);
};
const compareAsString = (left, right) => String(left).localeCompare(String(right));
const DAY_MS = 24 * 60 * 60 * 1000;
const calendarDateToMs = (date) => Date.UTC(Math.floor(date / 10000), Math.floor((date % 10000) / 100) - 1, date % 100);
// Splits YYYYMMDD calendar dates into runs of consecutive days, as [first, last] pairs.
const toConsecutiveRuns = (dates) => {
    const runs = [];
    for (const date of [...new Set(dates)].sort((left, right) => left - right)) {
        const run = runs.at(-1);
        if (run && calendarDateToMs(date) - calendarDateToMs(run[1]) === DAY_MS) run[1] = date;
        else runs.push([date, date]);
    }
    return runs;
};
const slugifyWebsiteDomainLabel = (value) => {
    const normalizedValue = cleanWebsiteText(value).normalize("NFKD").toLowerCase();
    let sanitizedValue = "";
    let previousCharacterWasHyphen = false;

    for (const currentCharacter of normalizedValue) {
        const isAsciiCharacter = (currentCharacter.codePointAt?.(0) ?? 0) <= 0x7f;
        if (!isAsciiCharacter) {
            continue;
        }

        if (isAsciiLowercaseLetterOrDigit(currentCharacter)) {
            sanitizedValue += currentCharacter;
            previousCharacterWasHyphen = false;
            continue;
        }

        if (!previousCharacterWasHyphen) {
            sanitizedValue += "-";
            previousCharacterWasHyphen = true;
        }
    }

    sanitizedValue = trimRepeatedCharacterEdges(sanitizedValue, "-");

    return sanitizedValue || "site";
};
const normalizeDirectBookingWebsiteIdSuffix = (value) => {
    let sanitizedValue = "";

    for (const currentCharacter of cleanWebsiteText(value).toLowerCase()) {
        if (isAsciiLowercaseLetterOrDigit(currentCharacter)) {
            sanitizedValue += currentCharacter;
        }
    }

    return sanitizedValue;
};
const buildLiveSiteDomainLabel = (siteName, siteId) => {
    const slugBase = trimRepeatedCharacterEdges(slugifyWebsiteDomainLabel(siteName).slice(0, 40), "-") || "site";
    const idSuffix = normalizeDirectBookingWebsiteIdSuffix(siteId).slice(0, 8) || "domits";
    const combinedLabel = `${slugBase}-${idSuffix}`;
    return trimRepeatedCharacterEdges(combinedLabel.slice(0, 63), "-");
};
const buildLiveSiteDomain = (siteName, siteId) =>
    `${buildLiveSiteDomainLabel(siteName, siteId)}.${getDirectBookingWebsiteFallbackDomainSuffix()}`;
const extractLiveSiteDomainIdSuffix = (domain) => {
    const normalizedDomain = normalizeDirectBookingWebsiteDomainInput(domain);
    const suffix = getDirectBookingWebsiteFallbackDomainSuffix();
    if (!normalizedDomain || !normalizedDomain.endsWith(`.${suffix}`)) {
        return "";
    }

    const hostLabel = normalizedDomain.slice(0, -(suffix.length + 1));
    const labelParts = hostLabel.split("-").filter(Boolean);
    return labelParts.at(-1) || "";
};
const normalizeDirectBookingWebsiteDomainInput = (value) => {
    const normalizedValue = cleanWebsiteText(value).toLowerCase();
    if (!normalizedValue) {
        return "";
    }

    const withoutProtocol = normalizedValue.replace(/^https?:\/\//, "");
    const hostSegment = withoutProtocol.split("/")[0] || "";
    return hostSegment.split(":")[0] || "";
};
const getRequestHostHeaderValue = (headers = {}) =>
    headers["x-forwarded-host"] ||
    headers["X-Forwarded-Host"] ||
    headers.host ||
    headers.Host ||
    "";
const isDirectBookingWebsiteCustomDomain = (domainEntry) =>
    String(domainEntry?.domainType || "").trim().toUpperCase() === DIRECT_BOOKING_WEBSITE_DOMAIN_TYPE_CUSTOM;
const selectDirectBookingWebsiteMainAddress = (site, domains = []) => {
    const liveFlaggedCustomDomain = domains.find(
        (domainEntry) =>
            domainEntry?.isPrimary === true &&
            isDirectBookingWebsiteCustomDomain(domainEntry) &&
            resolveDirectBookingWebsiteRuntimeDomainStatus(site, domainEntry) === "ACTIVE"
    );
    const mainAddress =
        liveFlaggedCustomDomain || domains.find((domainEntry) => isDirectBookingWebsiteFallbackDomain(domainEntry));
    if (!mainAddress?.domain) {
        return null;
    }

    return {
        domain: mainAddress.domain,
        status: resolveDirectBookingWebsiteRuntimeDomainStatus(site, mainAddress),
    };
};

export class PropertyController {

    propertyService;
    authManager;

    constructor(
        dynamoDbClient = new DynamoDBClient({}),
        systemManagerRepository = new SystemManagerRepository()
    ) {
        this.authManager = new AuthManager(dynamoDbClient, systemManagerRepository);
        this.propertyService = new PropertyService(dynamoDbClient, systemManagerRepository);
        this.propertyImageRepository = new PropertyImageRepository(systemManagerRepository);
        this.propertyDraftRepository = new PropertyDraftRepository(systemManagerRepository);
        this.directBookingWebsiteDraftRepository = new DirectBookingWebsiteDraftRepository(systemManagerRepository);
        this.directBookingWebsiteEventRepository = new DirectBookingWebsiteEventRepository(systemManagerRepository);
        this.directBookingWebsiteSiteRepository = new DirectBookingWebsiteSiteRepository(systemManagerRepository);
        this.directBookingWebsiteDomainRepository = new DirectBookingWebsiteDomainRepository(systemManagerRepository);
        this.directBookingWebsiteRatePlanService = new DirectBookingWebsiteRatePlanService();
        this.systemManagerRepository = systemManagerRepository;
        this.websiteQuoteService = null;
        this.websiteCustomDomainService = null;
        this.websiteQuoteTokenSecretPromise = null;
    }

    // -------------------------
    // POST /property
    // -------------------------
    async create(event) {
        try {
            const accessToken = event.headers.Authorization;
            const userId = await this.authManager.authorizeGroupRequest(accessToken, "Host")
            const eventBody = JSON.parse(event.body);
            const imageUploadMode = eventBody?.imageUploadMode || "legacy";
            const propertyId = eventBody?.propertyId;

            if (imageUploadMode === "presigned") {
                if (!propertyId) {
                    return {
                        statusCode: 400,
                        headers: responseHeaders,
                        body: JSON.stringify({ message: "Missing propertyId." })
                    };
                }
                await this.authManager.authorizeDraftOwnerRequest(accessToken, propertyId);
                const readyCount = await this.propertyImageRepository.getReadyImageCountByPropertyId(propertyId);
                if (readyCount < 5) {
                    return {
                        statusCode: 400,
                        headers: responseHeaders,
                        body: JSON.stringify({ message: "Minimum of 5 images required." })
                    };
                }
                if (eventBody?.property) {
                    eventBody.property.id = propertyId;
                }
            }

            const property = await this.createPropertyObject(
                new PropertyBuilder(),
                eventBody,
                userId,
                { skipImages: imageUploadMode === "presigned" }
            );

            await this.propertyService.create(property, { skipImages: imageUploadMode === "presigned" });

            if (imageUploadMode === "presigned" && propertyId) {
                await this.propertyDraftRepository.deleteDraft(propertyId);
            }

            await new PriceLabsCalendarNotifier().notifyListingChange(userId);

            return {
                statusCode: 201,
                headers: responseHeaders,
                body: property.property.id
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // POST /property/images/presign
    // -------------------------
    async createImageUploadUrls(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId;
            const files = Array.isArray(eventBody.files) ? eventBody.files : [];

            if (!propertyId) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }

            await this.authManager.authorizePropertyOrDraftOwnerRequest(accessToken, propertyId);
            await this.propertyDraftRepository.touchDraft(propertyId);

            if (files.length === 0) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "No files provided." })
                };
            }

            if (files.length > 60) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Maximum of 60 images allowed." })
                };
            }

            const existingCount = await this.propertyImageRepository.getImageCountByPropertyId(propertyId);
            if (existingCount + files.length > 60) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Maximum of 60 images allowed." })
                };
            }

            const uploads = [];
            for (const file of files) {
                const contentType = file?.contentType || "";
                const sizeBytes = Number(file?.size || 0);
                if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
                    throw new Error("Invalid file size.");
                }
                if (sizeBytes > 5 * 1024 * 1024) {
                    throw new Error("Image exceeds maximum upload size.");
                }
                const imageId = randomUUID();
                const presign = await this.propertyImageRepository.createPresignedOriginalUpload(
                    propertyId,
                    imageId,
                    contentType
                );
                uploads.push({
                    imageId,
                    key: presign.key,
                    url: presign.url,
                    contentType,
                    size: sizeBytes,
                });
            }

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({ uploads })
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // POST /property/images/confirm
    // -------------------------
    async confirmImageUploads(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId;
            const images = Array.isArray(eventBody.images) ? eventBody.images : [];

            if (!propertyId) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }
            await this.authManager.authorizePropertyOrDraftOwnerRequest(accessToken, propertyId);
            await this.propertyDraftRepository.touchDraft(propertyId);

            if (images.length === 0) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "No images provided." })
                };
            }

            const processed = [];
            for (const image of images) {
                const imageId = image?.imageId;
                const originalKey = image?.originalKey;
                const sortOrder = Number(image?.sortOrder || 0);
                if (!imageId || !originalKey) {
                    throw new Error("Missing imageId or originalKey.");
                }
                const result = await this.propertyImageRepository.processUploadedImage({
                    propertyId,
                    imageId,
                    originalKey,
                    sortOrder
                });
                processed.push(result);
            }

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({ images: processed })
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // PATCH /property/images/order
    // -------------------------
    async updateImageOrder(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId;
            const images = Array.isArray(eventBody.images) ? eventBody.images : [];

            if (!propertyId) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }
            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);

            if (images.length === 0) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "No images provided." })
                };
            }

            const normalized = images.map((image, index) => ({
                image_id: image.imageId,
                sort_order: Number.isFinite(Number(image.sortOrder))
                    ? Number(image.sortOrder)
                    : index,
            }));

            await this.propertyImageRepository.updateImageOrder(propertyId, normalized);

            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // DELETE /property/images
    // -------------------------
    async deletePropertyImage(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId;
            const imageId = eventBody.imageId;

            if (!propertyId || typeof propertyId !== "string") {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }

            if (!imageId || typeof imageId !== "string") {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing imageId." })
                };
            }

            await this.authManager.authorizePropertyOrDraftOwnerRequest(accessToken, propertyId);
            await this.propertyService.deleteImage(propertyId, imageId);

            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // PATCH /property/overview
    // -------------------------
    async updatePropertyOverview(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const rawBody = JSON.parse(event.body || "{}");
            const overviewPayload = this.extractOverviewPayload(rawBody);
            const requestValidationMessage = this.validateOverviewPayload(overviewPayload);
            if (requestValidationMessage) {
                return this.badRequest(requestValidationMessage);
            }

            const normalizedOverviewPayload = this.normalizeOverviewPayload(overviewPayload);

            const hostId = await this.authManager.authorizeOwnerRequest(accessToken, normalizedOverviewPayload.propertyId);
            await this.propertyService.updatePropertyOverview(
                normalizedOverviewPayload.propertyId,
                normalizedOverviewPayload.title,
                normalizedOverviewPayload.description,
                normalizedOverviewPayload.subtitle,
                {
                    capacity: normalizedOverviewPayload.capacity,
                    location: normalizedOverviewPayload.location,
                    pricing: normalizedOverviewPayload.pricing,
                    availabilityRestrictions: normalizedOverviewPayload.availabilityRestrictions,
                    checkIn: normalizedOverviewPayload.checkIn,
                    amenities: normalizedOverviewPayload.amenities,
                    rules: normalizedOverviewPayload.rules,
                    cancellationPolicy: normalizedOverviewPayload.cancellationPolicy,
                    bookingType: normalizedOverviewPayload.bookingType,
                    customRules: normalizedOverviewPayload.customRules,
                }
            );

            await new PriceLabsCalendarNotifier().notifyListingChange(hostId);

            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            if (this.isOverviewClientError(error)) {
                return this.badRequest(error.message);
            }
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    async updateRegistrationNumber(event) {
        try {
            const accessToken = event.headers?.Authorization || event.headers?.authorization;
            if (!accessToken) {
                throw new Unauthorized("You must be logged in.");
            }

            let rawBody;
            try {
                rawBody = JSON.parse(event.body || "{}");
            } catch {
                return this.badRequest("Invalid request body.");
            }
            if (rawBody === null || typeof rawBody !== "object" || Array.isArray(rawBody)) {
                return this.badRequest("Invalid request body.");
            }

            const propertyId = String(rawBody.propertyId || rawBody.property || "").trim();
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const result = await this.propertyService.updateRegistrationNumber(propertyId, rawBody.registrationNumber);

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(result),
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify({ message: error.message || "Something went wrong, please contact support." }),
            };
        }
    }

    // -------------------------
    // GET /property/calendar/overrides
    // -------------------------
    async getPropertyCalendarOverrides(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const query = event.queryStringParameters || {};
            const propertyId = String(query.propertyId || query.property || "").trim();
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            const normalizedRange = this.normalizeCalendarOverrideRangePayload(query);
            await this.authManager.authorizePropertyOwnerOrCoHostRequest(accessToken, propertyId);

            const overrides = await this.propertyService.getPropertyCalendarOverrides(propertyId, normalizedRange);
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({
                    propertyId,
                    overrides,
                }),
            };
        } catch (error) {
            console.error(error);
            if (this.isCalendarOverrideClientError(error)) {
                return this.badRequest(error.message);
            }
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            };
        }
    }

    // -------------------------
    // PATCH /property/calendar/overrides
    // -------------------------
    async updatePropertyCalendarOverrides(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const body = JSON.parse(event.body || "{}");
            const propertyId = String(body.propertyId || body.property || "").trim();
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }
            if (!Array.isArray(body.overrides)) {
                return this.badRequest("Calendar overrides must be an array.");
            }

            const normalizedOverrides = this.normalizeCalendarOverridesPayload(body.overrides);
            if (normalizedOverrides.length < 1) {
                return this.badRequest("Calendar overrides array is empty.");
            }

            const normalizedRange = this.normalizeCalendarOverrideRangePayload(body);
            const hostId = await this.authManager.authorizePropertyOwnerOrCoHostRequest(accessToken, propertyId);
            const previousOverrides = await this.getPreviousCalendarOverridesForChanges(propertyId, normalizedOverrides);
            const channexChanges = this.buildChannexCalendarChanges(propertyId, previousOverrides, normalizedOverrides);

            const overrides = await this.propertyService.updatePropertyCalendarOverrides(
                propertyId,
                normalizedOverrides,
                normalizedRange,
                channexChanges
            );

            await new PriceLabsCalendarNotifier().notifyCalendarChange(hostId);

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({
                    propertyId,
                    overrides,
                }),
            };
        } catch (error) {
            console.error(error);
            if (this.isCalendarOverrideClientError(error)) {
                return this.badRequest(error.message);
            }
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            };
        }
    }

    calendarDateIntToIsoDate(value) {
        const rawValue = String(value || "").trim();
        if (!/^\d{8}$/.test(rawValue)) {
            return null;
        }
        return `${rawValue.slice(0, 4)}-${rawValue.slice(4, 6)}-${rawValue.slice(6, 8)}`;
    }

    buildCalendarOverrideMap(overrides) {
        return new Map(
            (Array.isArray(overrides) ? overrides : [])
                .map((override) => {
                    const date = Number(override?.calendarDate ?? override?.date);
                    return Number.isInteger(date) ? [date, override] : null;
                })
                .filter(Boolean)
        );
    }

    compareCalendarOverrideField(previousOverride, nextOverride, field) {
        const previousValue = previousOverride?.[field] ?? null;
        const nextValue = nextOverride?.[field] ?? null;
        return previousValue !== nextValue;
    }

    async getPreviousCalendarOverridesForChanges(propertyId, normalizedOverrides) {
        const dates = normalizedOverrides.map((override) => Number(override.calendarDate)).filter(Number.isInteger);
        if (!dates.length) return [];

        return await this.propertyService.getPropertyCalendarOverrides(propertyId, {
            startDate: Math.min(...dates),
            endDate: Math.max(...dates),
        });
    }

    // Design D9: one change per change type and run of consecutive days, so a row never
    // covers a date its type did not change.
    buildChannexCalendarChanges(propertyId, previousOverrides, normalizedOverrides) {
        const previousByDate = this.buildCalendarOverrideMap(previousOverrides);
        const datesByType = new Map();
        for (const override of normalizedOverrides) {
            const previousOverride = previousByDate.get(override.calendarDate) || {};
            for (const [changeType, fields] of Object.entries(CALENDAR_CHANGE_FIELD_GROUPS)) {
                if (fields.some((field) => this.compareCalendarOverrideField(previousOverride, override, field))) {
                    datesByType.set(changeType, [...(datesByType.get(changeType) || []), override.calendarDate]);
                }
            }
        }

        return [...datesByType.keys()].sort(compareAsString).flatMap((changeType) =>
            toConsecutiveRuns(datesByType.get(changeType)).map(([first, last]) => ({
                domitsPropertyId: propertyId,
                changeTypes: [changeType],
                dateFrom: this.calendarDateIntToIsoDate(first),
                dateTo: this.calendarDateIntToIsoDate(last),
                source: ARI_CHANGE_SOURCE.CALENDAR,
            }))
        );
    }

    extractOverviewPayload(body) {
        return {
            propertyId: body.propertyId || body.property,
            title: body.title,
            description: body.description,
            subtitle: body.subtitle,
            capacity: body.capacity,
            location: body.location,
            pricing: body.pricing,
            availabilityRestrictions: body.availabilityRestrictions,
            checkIn: body.checkIn,
            amenities: body.amenities,
            rules: body.rules,
            cancellationPolicy: body.cancellationPolicy,
            bookingType: body.bookingType,
            customRules: body.customRules,
        };
    }

    validateOverviewPayload(payload) {
        return (
            this.validateOverviewRequiredFields(payload) ||
            this.validateOverviewOptionalObjects(payload) ||
            this.validatePricingPayload(payload.pricing) ||
            this.validateAvailabilityRestrictionsPayload(payload.availabilityRestrictions) ||
            this.validateCheckInPayload(payload.checkIn) ||
            this.validateAmenitiesPayload(payload.amenities) ||
            this.validateRulesPayload(payload.rules) ||
            this.validateCancellationPolicyPayload(payload.cancellationPolicy) ||
            this.validateOverviewTextContent(payload) ||
            this.validateCapacitySpaceType(payload.capacity) ||
            null
        );
    }

    validateOverviewRequiredFields(payload) {
        if (!payload.propertyId) {
            return "Missing propertyId.";
        }
        if (typeof payload.title !== "string" || typeof payload.description !== "string") {
            return "Title and description must be strings.";
        }
        if (payload.subtitle !== undefined && typeof payload.subtitle !== "string") {
            return "Subtitle must be a string.";
        }
        return null;
    }

    validateOverviewOptionalObjects(payload) {
        if (payload.capacity !== undefined && !this.isPlainObject(payload.capacity)) {
            return "Capacity must be an object.";
        }
        if (payload.location !== undefined && !this.isPlainObject(payload.location)) {
            return "Location must be an object.";
        }
        if (payload.checkIn !== undefined && !this.isPlainObject(payload.checkIn)) {
            return "Check-in must be an object.";
        }
        return null;
    }

    validatePricingPayload(pricing) {
        if (pricing === undefined) {
            return null;
        }
        if (!this.isPlainObject(pricing)) {
            return "Pricing must be an object.";
        }
        if (pricing.roomRate === undefined) {
            return "Pricing roomRate is required.";
        }
        const roomRate = Number(pricing.roomRate);
        if (!Number.isFinite(roomRate) || roomRate < 2) {
            return "Pricing roomRate must be a number greater than or equal to 2.";
        }

        const weekendRateRaw =
            pricing.weekendRate ?? pricing.weekendrate ?? pricing.weekendPrice ?? pricing.weekendprice;
        if (weekendRateRaw !== undefined && weekendRateRaw !== null && weekendRateRaw !== "") {
            const weekendRate = Number(weekendRateRaw);
            if (!Number.isFinite(weekendRate) || weekendRate < 2) {
                return "Pricing weekendRate must be a number greater than or equal to 2.";
            }
        }

        if (pricing.cleaning !== undefined && pricing.cleaning !== null) {
            const cleaning = Number(pricing.cleaning);
            if (!Number.isFinite(cleaning) || cleaning < 0) {
                return "Pricing cleaning must be a number greater than or equal to 0.";
            }
        }
        return null;
    }

    validateAvailabilityRestrictionsPayload(availabilityRestrictions) {
        if (availabilityRestrictions === undefined) {
            return null;
        }
        if (!Array.isArray(availabilityRestrictions)) {
            return "Availability restrictions must be an array.";
        }
        const hasInvalidRestriction = availabilityRestrictions.some(
            (restriction) => !this.isValidAvailabilityRestrictionEntry(restriction)
        );
        if (hasInvalidRestriction) {
            return "Availability restrictions must contain { restriction: string, value: number }.";
        }
        return null;
    }

    isValidAvailabilityRestrictionEntry(restriction) {
        if (!restriction || typeof restriction !== "object" || Array.isArray(restriction)) {
            return false;
        }
        if (typeof restriction.restriction !== "string" || !restriction.restriction.trim()) {
            return false;
        }
        const value = Number(restriction.value);
        return Number.isFinite(value) && value >= 0;
    }

    validateAmenitiesPayload(amenities) {
        if (amenities === undefined) {
            return null;
        }
        if (!Array.isArray(amenities)) {
            return "Amenities must be an array.";
        }
        const hasInvalidAmenityValue = amenities.some(
            (amenityId) => typeof amenityId !== "string" && typeof amenityId !== "number"
        );
        if (hasInvalidAmenityValue) {
            return "Amenities must contain string or number IDs.";
        }
        return null;
    }

    validateRulesPayload(rules) {
        if (rules === undefined) {
            return null;
        }
        if (!Array.isArray(rules)) {
            return "Rules must be an array.";
        }
        const hasInvalidRuleEntry = rules.some((rule) => !this.isValidRulePayloadEntry(rule));
        if (hasInvalidRuleEntry) {
            return "Rules must contain { rule: string, value: boolean }.";
        }
        return null;
    }

    isValidRulePayloadEntry(rule) {
        return (
            rule &&
            typeof rule === "object" &&
            !Array.isArray(rule) &&
            typeof rule.rule === "string" &&
            typeof rule.value === "boolean"
        );
    }

    validateCancellationPolicyPayload(cancellationPolicy) {
        if (cancellationPolicy === undefined) {
            return null;
        }
        if (typeof cancellationPolicy !== "string" || !toCancellationPolicyRuleName(cancellationPolicy)) {
            return "Cancellation policy must be one of: flexible, moderate, limited, firm, semi-strict, strict, super-strict, non-refundable.";
        }
        return null;
    }

    validateCheckInPayload(checkIn) {
        if (checkIn === undefined) {
            return null;
        }
        if (!this.isPlainObject(checkIn)) {
            return "Check-in must be an object.";
        }
        if (!this.isPlainObject(checkIn.checkIn) || !this.isPlainObject(checkIn.checkOut)) {
            return "Check-in must contain checkIn and checkOut objects.";
        }

        const normalizedCheckInFrom = this.normalizeTimeValue(checkIn.checkIn.from, "Check-in from");
        const normalizedCheckInTill = this.normalizeTimeValue(checkIn.checkIn.till, "Check-in till");
        const normalizedCheckOutFrom = this.normalizeTimeValue(checkIn.checkOut.from, "Check-out from");
        const normalizedCheckOutTill = this.normalizeTimeValue(checkIn.checkOut.till, "Check-out till");

        if (!normalizedCheckInFrom || !normalizedCheckInTill || !normalizedCheckOutFrom || !normalizedCheckOutTill) {
            return "Check-in must contain valid time values.";
        }
        return null;
    }

    validateOverviewTextContent(payload) {
        if (!payload.title.trim() || !payload.description.trim()) {
            return "Title and description cannot be empty.";
        }
        return null;
    }

    validateCapacitySpaceType(capacity) {
        if (!capacity || capacity.spaceType === undefined) {
            return null;
        }
        if (typeof capacity.spaceType !== "string" || !capacity.spaceType.trim()) {
            return "Capacity spaceType cannot be empty.";
        }
        return null;
    }

    resolveBookingType(value) {
        if (value === "inquiry" || value === "direct") {
            return value;
        }
        return undefined;
    }

    normalizeOverviewPayload(payload) {
        return {
            propertyId: payload.propertyId,
            title: payload.title.trim(),
            description: payload.description.trim(),
            subtitle: typeof payload.subtitle === "string" ? payload.subtitle.trim() : undefined,
            capacity: payload.capacity ? this.normalizeCapacityPayload(payload.capacity) : undefined,
            location: payload.location ? this.normalizeLocationPayload(payload.location) : undefined,
            pricing: payload.pricing ? this.normalizePricingPayload(payload.pricing) : undefined,
            availabilityRestrictions: Array.isArray(payload.availabilityRestrictions)
                ? this.normalizeAvailabilityRestrictionsPayload(payload.availabilityRestrictions)
                : undefined,
            checkIn: payload.checkIn ? this.normalizeCheckInPayload(payload.checkIn) : undefined,
            amenities: Array.isArray(payload.amenities)
                ? Array.from(new Set(payload.amenities.map((amenityId) => String(amenityId).trim()).filter(Boolean)))
                : undefined,
            rules: Array.isArray(payload.rules)
                ? Array.from(
                    new Map(
                        payload.rules
                            .map((rule) => ({
                                rule: String(rule.rule || "").trim(),
                                value: Boolean(rule.value),
                            }))
                            .filter((rule) => rule.rule)
                            .map((rule) => [rule.rule, rule])
                    ).values()
                )
                : undefined,
            customRules: Array.isArray(payload.customRules)
                ? Array.from(
                    new Map(
                        payload.customRules
                            .map((rule) => ({
                                category: String(rule?.category || "").trim(),
                                rule_text: String(rule?.rule_text || rule?.ruleText || "").trim(),
                                enabled: rule?.enabled !== false,
                            }))
                            .filter((rule) => rule.category && rule.rule_text)
                            .map((rule) => [`${rule.category}::${rule.rule_text}`, rule])
                    ).values()
                )
                : undefined,
            cancellationPolicy:
                typeof payload.cancellationPolicy === "string" ? payload.cancellationPolicy.trim() : undefined,
            bookingType: this.resolveBookingType(payload.bookingType),
        };
    }

    normalizeCheckInPayload(checkIn) {
        if (!this.isPlainObject(checkIn) || !this.isPlainObject(checkIn.checkIn) || !this.isPlainObject(checkIn.checkOut)) {
            throw new TypeError("Check-in must contain checkIn and checkOut objects.");
        }

        return {
            checkIn: {
                from: this.normalizeTimeValue(checkIn.checkIn.from, "Check-in from"),
                till: this.normalizeTimeValue(checkIn.checkIn.till, "Check-in till"),
            },
            checkOut: {
                from: this.normalizeTimeValue(checkIn.checkOut.from, "Check-out from"),
                till: this.normalizeTimeValue(checkIn.checkOut.till, "Check-out till"),
            },
        };
    }

    normalizeTimeValue(value, fieldName) {
        if (typeof value !== "string") {
            throw new TypeError(`${fieldName} must be a valid time string.`);
        }

        const normalizedValue = value.trim();
        if (!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(normalizedValue)) {
            throw new TypeError(`${fieldName} must be a valid time string.`);
        }
        return normalizedValue.length === 5 ? `${normalizedValue}:00` : normalizedValue;
    }

    normalizePricingPayload(pricing) {
        const roomRate = Number(pricing.roomRate);
        if (!Number.isFinite(roomRate) || roomRate < 2) {
            throw new Error("Pricing roomRate must be a number greater than or equal to 2.");
        }
        const normalizedPricing = {
            roomRate: Math.trunc(roomRate),
        };

        const weekendRateRaw =
            pricing.weekendRate ?? pricing.weekendrate ?? pricing.weekendPrice ?? pricing.weekendprice;
        if (weekendRateRaw !== undefined && weekendRateRaw !== null && weekendRateRaw !== "") {
            const weekendRate = Number(weekendRateRaw);
            if (!Number.isFinite(weekendRate) || weekendRate < 2) {
                throw new Error("Pricing weekendRate must be a number greater than or equal to 2.");
            }
            normalizedPricing.weekendRate = Math.trunc(weekendRate);
        }

        if (pricing.cleaning !== undefined && pricing.cleaning !== null) {
            const cleaning = Number(pricing.cleaning);
            if (!Number.isFinite(cleaning) || cleaning < 0) {
                throw new Error("Pricing cleaning must be a number greater than or equal to 0.");
            }
            normalizedPricing.cleaning = Math.trunc(cleaning);
        }
        return normalizedPricing;
    }

    normalizeCalendarOverrideRangePayload(payload) {
        const startDateRaw = payload?.startDate ?? payload?.fromDate ?? payload?.dateFrom;
        const endDateRaw = payload?.endDate ?? payload?.toDate ?? payload?.dateTo;

        const startDate =
            startDateRaw === undefined || startDateRaw === null || startDateRaw === ""
                ? null
                : this.normalizeCalendarDateValue(startDateRaw, "startDate");
        const endDate =
            endDateRaw === undefined || endDateRaw === null || endDateRaw === ""
                ? null
                : this.normalizeCalendarDateValue(endDateRaw, "endDate");

        if (startDate && endDate) {
            return {
                startDate: Math.min(startDate, endDate),
                endDate: Math.max(startDate, endDate),
            };
        }

        if (startDate) {
            return { startDate };
        }
        if (endDate) {
            return { endDate };
        }
        return {};
    }

    normalizeCalendarOverridesPayload(overrides) {
        const normalizedOverrides = Array.from(
            new Map(
                (Array.isArray(overrides) ? overrides : [])
                    .map((entry) => {
                        if (!this.isPlainObject(entry)) {
                            throw new TypeError("Calendar overrides must contain objects.");
                        }

                        const dateRaw = entry.date ?? entry.calendarDate ?? entry.day;
                        const calendarDate = this.normalizeCalendarDateValue(dateRaw, "date");

                        const nightlyPriceRaw =
                            entry.nightlyPrice ??
                            entry.nightly_rate ??
                            entry.price;

                        let nightlyPrice = null;
                        if (
                            nightlyPriceRaw !== undefined &&
                            nightlyPriceRaw !== null &&
                            nightlyPriceRaw !== ""
                        ) {
                            const parsedNightlyPrice = Number(nightlyPriceRaw);
                            if (!Number.isFinite(parsedNightlyPrice) || parsedNightlyPrice < 2) {
                                throw new Error(
                                    "Calendar override nightlyPrice must be a number greater than or equal to 2."
                                );
                            }
                            nightlyPrice = Math.trunc(parsedNightlyPrice);
                        }

                        const isAvailable = this.normalizeCalendarOverrideBoolean(
                            entry.isAvailable,
                            "isAvailable"
                        );
                        const stopSell = this.normalizeCalendarOverrideBoolean(
                            entry.stopSell ?? entry.stop_sell,
                            "stopSell"
                        );
                        const closedToArrival = this.normalizeCalendarOverrideBoolean(
                            entry.closedToArrival ?? entry.closed_to_arrival,
                            "closedToArrival"
                        );
                        const closedToDeparture = this.normalizeCalendarOverrideBoolean(
                            entry.closedToDeparture ?? entry.closed_to_departure,
                            "closedToDeparture"
                        );
                        const minStay = this.normalizeCalendarOverrideOptionalInteger(
                            entry.minStay ?? entry.min_stay,
                            "minStay"
                        );
                        const maxStay = this.normalizeCalendarOverrideOptionalInteger(
                            entry.maxStay ?? entry.max_stay,
                            "maxStay"
                        );

                        const priceLabsIgnoredRaw = entry.priceLabsIgnored ?? entry.pricelabs_ignored;
                        const priceLabsIgnored = priceLabsIgnoredRaw === null || priceLabsIgnoredRaw === undefined
                            ? null : Boolean(priceLabsIgnoredRaw);

                        return [
                            calendarDate,
                            {
                                calendarDate,
                                isAvailable,
                                nightlyPrice,
                                priceLabsIgnored,
                                stopSell,
                                closedToArrival,
                                closedToDeparture,
                                minStay,
                                maxStay,
                            },
                        ];
                    })
                    .filter(Boolean)
            ).values()
        );

        return normalizedOverrides;
    }

    normalizeCalendarOverrideOptionalInteger(value, fieldName) {
        if (
            value === undefined ||
            value === null ||
            value === "" ||
            (typeof value === "string" && value.trim() === "")
        ) {
            return null;
        }

        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) {
            throw new Error(`Calendar override ${fieldName} must be a number greater than or equal to 0.`);
        }
        return Math.trunc(parsed);
    }

    normalizeCalendarOverrideBoolean(value, fieldName) {
        if (value === undefined || value === null || value === "") {
            return null;
        }
        if (typeof value === "boolean") {
            return value;
        }
        if (typeof value === "number") {
            if (value === 1) {
                return true;
            }
            if (value === 0) {
                return false;
            }
        }
        if (typeof value === "string") {
            const normalized = value.trim().toLowerCase();
            if (normalized === "true" || normalized === "1") {
                return true;
            }
            if (normalized === "false" || normalized === "0") {
                return false;
            }
        }
        throw new Error(`Calendar override ${fieldName} must be a boolean.`);
    }

    normalizeCalendarDateValue(value, fieldName) {
        if (value === undefined || value === null || value === "") {
            throw new Error(`Calendar override ${fieldName} is required.`);
        }

        if (typeof value === "string") {
            const trimmed = value.trim();
            const ymdParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
            if (ymdParts) {
                const year = Number(ymdParts[1]);
                const month = Number(ymdParts[2]);
                const day = Number(ymdParts[3]);
                return this.normalizeCalendarDateParts(year, month, day, fieldName);
            }

            if (/^\d{8}$/.test(trimmed)) {
                const numericDate = Number(trimmed);
                return this.normalizeCalendarDateInteger(numericDate, fieldName);
            }
        }

        const numericValue = Number(value);
        if (!Number.isFinite(numericValue) || numericValue <= 0) {
            throw new Error(`Calendar override ${fieldName} is invalid.`);
        }

        const truncatedValue = Math.trunc(numericValue);
        if (truncatedValue >= 10000101 && truncatedValue <= 99991231) {
            return this.normalizeCalendarDateInteger(truncatedValue, fieldName);
        }

        const milliseconds = truncatedValue > 1000000000000 ? truncatedValue : truncatedValue * 1000;
        const date = new Date(milliseconds);
        if (Number.isNaN(date.getTime())) {
            throw new TypeError(`Calendar override ${fieldName} is invalid.`);
        }

        return this.normalizeCalendarDateParts(
            date.getUTCFullYear(),
            date.getUTCMonth() + 1,
            date.getUTCDate(),
            fieldName
        );
    }

    normalizeCalendarDateInteger(value, fieldName) {
        const year = Math.trunc(value / 10000);
        const month = Math.trunc((value % 10000) / 100);
        const day = value % 100;
        return this.normalizeCalendarDateParts(year, month, day, fieldName);
    }

    normalizeCalendarDateParts(year, month, day, fieldName) {
        if (
            !Number.isFinite(year) ||
            !Number.isFinite(month) ||
            !Number.isFinite(day) ||
            month < 1 ||
            month > 12 ||
            day < 1 ||
            day > 31
        ) {
            throw new Error(`Calendar override ${fieldName} is invalid.`);
        }

        const normalizedDate = new Date(Date.UTC(year, month - 1, day));
        const isExactDate =
            normalizedDate.getUTCFullYear() === year &&
            normalizedDate.getUTCMonth() + 1 === month &&
            normalizedDate.getUTCDate() === day;
        if (!isExactDate) {
            throw new Error(`Calendar override ${fieldName} is invalid.`);
        }

        return year * 10000 + month * 100 + day;
    }

    normalizeAvailabilityRestrictionsPayload(availabilityRestrictions) {
        return Array.from(
            new Map(
                availabilityRestrictions
                    .map((restriction) => ({
                        restriction: String(restriction.restriction || "").trim(),
                        value: Number(restriction.value),
                    }))
                    .filter((restriction) => restriction.restriction && Number.isFinite(restriction.value))
                    .map((restriction) => [
                        restriction.restriction,
                        {
                            restriction: restriction.restriction,
                            value: Math.max(0, Math.trunc(restriction.value)),
                        },
                    ])
            ).values()
        );
    }

    normalizeCapacityPayload(capacity) {
        const normalizedSpaceType = typeof capacity.spaceType === "string" ? capacity.spaceType.trim() : undefined;
        return {
            spaceType: normalizedSpaceType,
            guests: this.normalizeCapacityNumber(capacity.guests, "guests"),
            bedrooms: this.normalizeCapacityNumber(capacity.bedrooms, "bedrooms"),
            beds: this.normalizeCapacityNumber(capacity.beds, "beds"),
            bathrooms: this.normalizeCapacityNumber(capacity.bathrooms, "bathrooms"),
        };
    }

    normalizeCapacityNumber(value, field) {
        if (value === undefined || value === null) {
            return undefined;
        }
        const parsedValue = Number(value);
        if (!Number.isFinite(parsedValue) || parsedValue < 0) {
            throw new Error(`Invalid capacity field: ${field}.`);
        }
        return Math.trunc(parsedValue);
    }

    normalizeLocationPayload(locationPayload) {
        const street = typeof locationPayload.street === "string" ? locationPayload.street.trim() : "";
        const postalCode = typeof locationPayload.postalCode === "string" ? locationPayload.postalCode.trim() : "";
        const city = typeof locationPayload.city === "string" ? locationPayload.city.trim() : "";
        const country = typeof locationPayload.country === "string" ? locationPayload.country.trim() : "";
        const extensionFromBody =
            typeof locationPayload.houseNumberExtension === "string"
                ? locationPayload.houseNumberExtension.trim()
                : "";

        const houseNumberRaw = locationPayload.houseNumber;
        let houseNumber = null;
        let houseNumberExtension = extensionFromBody;
        if (typeof houseNumberRaw === "number" && Number.isFinite(houseNumberRaw)) {
            houseNumber = Math.trunc(houseNumberRaw);
        } else if (typeof houseNumberRaw === "string") {
            const parsedHouseNumber = this.parseHouseNumberString(houseNumberRaw);
            if (!parsedHouseNumber) {
                throw new Error("Location houseNumber must start with a number.");
            }
            houseNumber = parsedHouseNumber.houseNumber;
            if (!houseNumberExtension) {
                houseNumberExtension = parsedHouseNumber.houseNumberExtension;
            }
        }

        const limitError = getLocationLimitError({ houseNumber, houseNumberExtension });
        if (limitError) {
            throw new Error(limitError);
        }

        if (!street || !postalCode || !city || !country || !Number.isFinite(houseNumber)) {
            throw new Error("Location requires street, houseNumber, postalCode, city and country.");
        }

        return {
            street,
            houseNumber,
            houseNumberExtension,
            postalCode,
            city,
            country,
        };
    }

    parseHouseNumberString(houseNumberValue) {
        const normalizedValue = String(houseNumberValue || "").trim();
        if (!normalizedValue) {
            return null;
        }

        let digitEndIndex = 0;
        while (
            digitEndIndex < normalizedValue.length &&
            normalizedValue[digitEndIndex] >= "0" &&
            normalizedValue[digitEndIndex] <= "9"
        ) {
            digitEndIndex += 1;
        }

        if (digitEndIndex === 0) {
            return null;
        }

        const parsedHouseNumber = Number(normalizedValue.slice(0, digitEndIndex));

        return {
            houseNumber: Math.trunc(parsedHouseNumber),
            houseNumberExtension: normalizedValue.slice(digitEndIndex).trim(),
        };
    }

    isPlainObject(value) {
        return typeof value === "object" && value !== null && !Array.isArray(value);
    }

    isOverviewClientError(error) {
        return (
            error?.message?.startsWith("Invalid capacity field:") ||
            error?.message?.startsWith("Location ") ||
            error?.message?.startsWith("Pricing ") ||
            error?.message?.startsWith("Check-in ") ||
            error?.message?.startsWith("Check-out ") ||
            error?.message?.startsWith("Unknown availability restrictions:") ||
            error?.message?.startsWith("Unknown amenity IDs:") ||
            error?.message?.startsWith("Unknown policy rules:")
        );
    }

    isCalendarOverrideClientError(error) {
        return (
            error?.message?.startsWith("Calendar override") ||
            error?.message?.startsWith("Calendar overrides") ||
            error?.statusCode === 400
        );
    }

    async authorizeSitePropertyOwners(hostId, mainPropertyId, overridesList, storedOverridesList = []) {
        const sitePropertyIds = new Set(
            overridesList.flatMap((overrides) => listNewSitePropertyIds(overrides, mainPropertyId, storedOverridesList))
        );
        await this.getWebsiteSitePropertySnapshots().assertOwnedByHost({ hostId, propertyIds: [...sitePropertyIds] });
    }

    parseWebsiteOverridePayload(payload, fieldName) {
        if (payload === undefined || payload === null) {
            return {};
        }

        if (typeof payload !== "object" || Array.isArray(payload)) {
            throw new TypeError(`${fieldName} must be a plain object.`);
        }

        return payload;
    }

    parseOptionalWebsiteOverridePayload(payload, fieldName) {
        if (payload === undefined) {
            return undefined;
        }

        return this.parseWebsiteOverridePayload(payload, fieldName);
    }

    parseOptionalWebsiteBuildCompletionPayload(payload) {
        if (payload === undefined) {
            return undefined;
        }

        if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
            throw new TypeError("buildCompletion must be a plain object.");
        }

        const attemptId = String(payload.attemptId || "").trim();
        if (!attemptId) {
            throw new TypeError("buildCompletion.attemptId is required.");
        }

        const flowId = String(payload.flowId || "").trim();
        const templateKey = String(payload.templateKey || "").trim();
        const phase = String(payload.phase || "").trim();
        const durationMs = Number(payload.durationMs);

        return {
            attemptId,
            flowId,
            templateKey,
            phase,
            durationMs: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) : null,
        };
    }

    parseWebsiteDeleteReasons(payload) {
        if (payload === undefined || payload === null) {
            return [];
        }

        if (!Array.isArray(payload)) {
            throw new TypeError("deleteReasons must be an array.");
        }

        return [...new Set(
            payload
                .map((reason) => String(reason || "").trim())
                .filter(Boolean)
        )];
    }

    parseWebsiteAnalyticsPayload(payload) {
        if (payload === undefined || payload === null) {
            return {};
        }

        if (!this.isPlainObject(payload)) {
            throw new TypeError("payload must be a plain object.");
        }

        return payload;
    }

    parseWebsiteAnalyticsDuration(payloadValue, fieldName) {
        const parsedValue = Number(payloadValue);
        if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
            throw new TypeError(`${fieldName} must be a positive number.`);
        }

        return Math.round(parsedValue);
    }

    normalizeWebsiteBuildAnalyticsPayload(eventType, payload) {
        const attemptId = String(payload?.attemptId || "").trim();
        const flowId = String(payload?.flowId || "").trim();
        const templateKey = String(payload?.templateKey || "").trim();
        if (eventType === "WEBSITE_BUILD_FLOW_STARTED" || eventType === "WEBSITE_BUILD_FLOW_ABANDONED") {
            if (!flowId) {
                throw new TypeError("payload.flowId is required for website build flow analytics.");
            }

            return {
                flowId,
                ...(templateKey ? { templateKey } : {}),
            };
        }

        if (!attemptId) {
            throw new TypeError("payload.attemptId is required for website build analytics.");
        }

        const normalizedPayload = {
            attemptId,
        };

        if (flowId) {
            normalizedPayload.flowId = flowId;
        }

        if (templateKey) {
            normalizedPayload.templateKey = templateKey;
        }

        if (eventType === "WEBSITE_PREVIEW_READY" || eventType === "WEBSITE_BUILD_SUCCEEDED" || eventType === "WEBSITE_BUILD_FAILED") {
            normalizedPayload.durationMs = this.parseWebsiteAnalyticsDuration(payload?.durationMs, "payload.durationMs");
        }

        if (eventType === "WEBSITE_BUILD_FAILED") {
            const phase = String(payload?.phase || "").trim();
            if (phase) {
                normalizedPayload.phase = phase;
            }
        }

        return normalizedPayload;
    }

    normalizeWebsiteSurfaceAnalyticsPayload(payload) {
        const surface = String(payload?.surface || "").trim().toLowerCase();
        const viewport = String(payload?.viewport || "").trim().toLowerCase();

        if (!WEBSITE_ANALYTICS_SURFACES.has(surface)) {
            throw new TypeError("payload.surface must be 'preview' or 'live'.");
        }

        if (!WEBSITE_ANALYTICS_VIEWPORTS.has(viewport)) {
            throw new TypeError("payload.viewport must be 'mobile', 'tablet', or 'desktop'.");
        }

        return {
            surface,
            viewport,
            durationMs: this.parseWebsiteAnalyticsDuration(payload?.durationMs, "payload.durationMs"),
        };
    }

    normalizeWebsiteAnalyticsPayload(eventType, payload) {
        if (WEBSITE_HOST_ANALYTICS_EVENT_TYPES.has(eventType)) {
            return this.normalizeWebsiteBuildAnalyticsPayload(eventType, payload);
        }

        if (eventType === "SITE_LCP_RECORDED") {
            return this.normalizeWebsiteSurfaceAnalyticsPayload(payload);
        }

        throw new TypeError("Unsupported website eventType.");
    }

    normalizeDirectBookingWebsiteStatus(status) {
        const normalizedStatus = String(status || "").trim().toUpperCase();
        if (!DIRECT_BOOKING_WEBSITE_PUBLIC_STATUSES.has(normalizedStatus)) {
            throw new TypeError("website site status must be DRAFT, PREVIEW, PUBLISHED, or SUSPENDED.");
        }

        return normalizedStatus;
    }

    normalizeDirectBookingWebsiteDomainStatus(status) {
        const normalizedStatus = String(status || "").trim().toUpperCase();
        if (!DIRECT_BOOKING_WEBSITE_DOMAIN_STATUSES.has(normalizedStatus)) {
            throw new TypeError("website domain status must be PENDING, VERIFIED, ACTIVE, FAILED, or DISABLED.");
        }

        return normalizedStatus;
    }

    buildDirectBookingWebsiteName({ draft, propertyDetails }) {
        const draftSiteTitle = cleanWebsiteText(draft?.publishedContentOverrides?.siteTitle);
        if (draftSiteTitle) {
            return draftSiteTitle;
        }

        const propertyTitle = cleanWebsiteText(propertyDetails?.property?.title);
        if (propertyTitle) {
            return propertyTitle;
        }

        return `Website ${String(draft?.propertyId || "").slice(0, 8)}`;
    }

    ensureDirectBookingWebsitePublishEligibility(propertyDetails) {
        if (!propertyDetails?.property || this.isPlainObject(propertyDetails.property) === false) {
            throw new TypeError("Listing data could not be loaded for this live site.");
        }

        if (String(propertyDetails.property.status ?? "").trim().toUpperCase() !== "ACTIVE") {
            throw new WebsitePublishNotAllowedError();
        }
    }

    buildDirectBookingWebsiteSummary(site, domains = []) {
        if (!site) {
            return null;
        }

        const normalizedDomains = (Array.isArray(domains) ? domains : []).map((domainEntry) => {
            if (!domainEntry || typeof domainEntry !== "object") {
                return domainEntry;
            }

            const resolvedStatus = resolveDirectBookingWebsiteRuntimeDomainStatus(site, domainEntry);
            if (!resolvedStatus || resolvedStatus === domainEntry.status) {
                return domainEntry;
            }

            return {
                ...domainEntry,
                status: resolvedStatus,
            };
        });
        const selectedDomainRow = normalizedDomains.find((domainEntry) => domainEntry?.isPrimary) || normalizedDomains[0] || null;
        const isReachable = site.status === "PUBLISHED" && selectedDomainRow?.status === "ACTIVE";

        return {
            site,
            primaryDomain: selectedDomainRow,
            domains: normalizedDomains,
            isReachable,
        };
    }

    buildPublicDirectBookingWebsiteResolution(site, domain) {
        const siteSummary = this.buildDirectBookingWebsiteSummary(site, domain ? [domain] : []);
        if (!siteSummary?.site || !siteSummary?.primaryDomain) {
            return null;
        }

        return {
            siteId: siteSummary.site.id,
            propertyId: siteSummary.site.propertyId,
            templateKey: siteSummary.site.templateKey,
            primaryLocale: siteSummary.site.primaryLocale,
            siteName: siteSummary.site.siteName,
            siteStatus: siteSummary.site.status,
            publishedAt: siteSummary.site.publishedAt,
            isReachable: siteSummary.isReachable,
            domain: toPublicWebsiteDomainView(siteSummary.primaryDomain),
        };
    }

    buildPublicDirectBookingWebsiteRenderPayload(
        site,
        domain,
        propertySnapshot = undefined,
        primaryDomain = null,
        host = null,
        contentOverrides = site?.publishedContentOverrides,
        siteProperties = [],
        allowsEliteSiteFeatures = false
    ) {
        const resolution = this.buildPublicDirectBookingWebsiteResolution(site, domain);
        if (!resolution) {
            return null;
        }

        const mainPropertySlug = findMainSitePropertySlug(contentOverrides, site.propertyId);
        const publicContentOverrides = Object.fromEntries(
            Object.entries(contentOverrides || {}).filter(([key]) => key !== SITE_PROPERTIES_OVERRIDE_KEY)
        );
        const payload = {
            resolution,
            site: toPublicWebsiteSiteView(site),
            domain: toPublicWebsiteDomainView(domain),
            primaryDomain,
            host: host || buildEmptyPublicWebsiteHost(),
            propertySnapshot: toPublicWebsitePropertySnapshotView(
                propertySnapshot && typeof propertySnapshot === "object"
                    ? propertySnapshot
                    : site.publishedPropertySnapshot || {}
            ),
            contentOverrides: publicContentOverrides,
            themeOverrides: site.publishedThemeOverrides || {},
            renderSource: "published_site",
        };
        return {
            ...payload,
            ...(siteProperties.length > 0 ? { siteProperties } : {}),
            ...(allowsEliteSiteFeatures ? { allowsEliteSiteFeatures: true } : {}),
            ...(mainPropertySlug ? { mainPropertySlug } : {}),
        };
    }

    async buildPublicPropertySnapshotForWebsiteRender(site) {
        const publishedPropertySnapshot =
            site?.publishedPropertySnapshot && typeof site.publishedPropertySnapshot === "object"
                ? site.publishedPropertySnapshot
                : {};
        const propertyId = cleanWebsiteText(
            site?.propertyId ||
            publishedPropertySnapshot?.property?.id ||
            publishedPropertySnapshot?.property?.ID ||
            publishedPropertySnapshot?.id ||
            publishedPropertySnapshot?.ID
        );

        if (!propertyId) {
            return publishedPropertySnapshot;
        }

        try {
            const calendarAvailability = await this.propertyService.getPublicCalendarAvailability(propertyId);
            return {
                ...publishedPropertySnapshot,
                calendarAvailability,
            };
        } catch {
            return publishedPropertySnapshot;
        }
    }

    resolveRequestedStandaloneWebsiteDomain(event) {
        const domainQueryValue =
            event.queryStringParameters?.domain ||
            event.queryStringParameters?.host ||
            getRequestHostHeaderValue(event.headers || {});
        return normalizeDirectBookingWebsiteDomainInput(domainQueryValue);
    }

    async resolvePublicDirectBookingWebsiteByDomain(domainInput) {
        const normalizedDomain = normalizeDirectBookingWebsiteDomainInput(domainInput);
        if (!normalizedDomain) {
            throw new TypeError("Missing website domain.");
        }

        let domain = await this.directBookingWebsiteDomainRepository.getDomainByName(normalizedDomain);
        if (!domain) {
            const publishedSite = await this.resolvePublishedSiteByFallbackDomain(normalizedDomain);
            if (!publishedSite) {
                return null;
            }

            domain = await this.resolveOrCreatePrimaryLiveDomain(publishedSite);
            if (!domain || normalizeDirectBookingWebsiteDomainInput(domain.domain) !== normalizedDomain) {
                return null;
            }

            return { site: publishedSite, domain };
        }

        if (!domain) {
            return null;
        }

        const site = await this.directBookingWebsiteSiteRepository.getSiteById(domain.siteId);
        if (!site) {
            return null;
        }

        return { site, domain };
    }

    async getPublicRenderableDirectBookingWebsiteById(siteId) {
        const normalizedSiteId = cleanWebsiteText(siteId);
        if (!normalizedSiteId) {
            throw new TypeError("Missing website siteId.");
        }

        const site = await this.directBookingWebsiteSiteRepository.getSiteById(normalizedSiteId);
        if (!site) {
            return null;
        }

        const domains = await this.directBookingWebsiteDomainRepository.listDomainsBySiteId(site.id);
        const selectedDomainRow =
            domains.find((domainEntry) => domainEntry?.isPrimary) ||
            domains.find((domainEntry) => Boolean(domainEntry?.domain)) ||
            null;
        const healedPrimaryDomain =
            selectedDomainRow || (site.status === "PUBLISHED" ? await this.resolveOrCreatePrimaryLiveDomain(site) : null);
        const storedSiteDomains = selectedDomainRow ? domains : null;

        return {
            site,
            domain: healedPrimaryDomain,
            siteDomains: storedSiteDomains,
        };
    }

    createStaticPageWithdrawal(pageStore = new StaticPageStore()) {
        return new StaticPageWithdrawal({
            pageStore,
            tenantRepository: new CloudFrontTenantRepository(),
            domainRepository: this.directBookingWebsiteDomainRepository,
        });
    }

    createStaticPageWorker() {
        const pageStore = new StaticPageStore();
        return new StaticPageWorker({
            outboxRepository: new StaticPageOutboxRepository(),
            siteRepository: this.directBookingWebsiteSiteRepository,
            domainRepository: this.directBookingWebsiteDomainRepository,
            pageStore,
            renderer: new StaticPageRenderer(),
            withdrawal: this.createStaticPageWithdrawal(pageStore),
        });
    }

    createStaticPageReconciler() {
        const pageStore = new StaticPageStore();
        return new StaticPageReconciler({
            pageStore,
            siteRepository: this.directBookingWebsiteSiteRepository,
            domainRepository: this.directBookingWebsiteDomainRepository,
            outboxRepository: new StaticPageOutboxRepository(),
            withdrawal: this.createStaticPageWithdrawal(pageStore),
        });
    }

    async reconcileStaticPages(event) {
        const summary = await this.createStaticPageReconciler().run({ limit: event?.limit });
        if (summary.errors.length > 0 || summary.stuck.length > 0) {
            throw new Error(
                `The static page reconciliation left ${summary.errors.length} failures and ${summary.stuck.length} stuck sites: ` +
                    JSON.stringify(summary)
            );
        }

        return {
            statusCode: 200,
            body: JSON.stringify(summary),
        };
    }

    async queueAllStaticPages() {
        const { siteIds, complete } = await this.directBookingWebsiteSiteRepository.queueStaticPagesForPublishedSites();
        if (!complete) {
            throw new Error(`Queued ${siteIds.length} sites and stopped; more published sites remain than one run may queue.`);
        }

        return {
            statusCode: 200,
            body: JSON.stringify({ queued: siteIds.length, siteIds }),
        };
    }

    createWebsiteCleanupService() {
        return new WebsiteCleanupService({
            siteRepository: this.directBookingWebsiteSiteRepository,
            propertyRepository: this.propertyService.propertyRepository,
            unpublisher: this.createWebsiteUnpublisher(),
        });
    }

    async unpublishSitesOfInactiveListings(event) {
        const summary = await this.createWebsiteCleanupService().unpublishSitesOfInactiveListings({
            apply: event?.apply,
            limit: event?.limit,
        });
        if (summary.errors.length > 0) {
            throw new Error(
                `The website cleanup left ${summary.errors.length} failures: ` + JSON.stringify(summary)
            );
        }

        return {
            statusCode: 200,
            body: JSON.stringify(summary),
        };
    }

    async withdrawStaticPageSafely(site) {
        try {
            const withdrawn = await this.createStaticPageWithdrawal().withdrawSite(site.id);
            [
                ...withdrawn.invalidationErrors,
                ...(withdrawn.redirectErrors || []),
                ...(withdrawn.sitePageErrors || []),
            ].forEach((failure) => {
                console.error(`[StaticPage] withdrawing site ${site.id} left a failure:`, failure);
            });
        } catch (error) {
            console.error(`[StaticPage] withdrawing the page of site ${site.id} failed; the reconciler will remove it.`, error);
        }
    }

    async buildStaticPages(event) {
        const summary = await this.createStaticPageWorker().run({ limit: event?.limit });
        if (summary.failed > 0 || summary.errors.length > 0) {
            throw new Error(
                `The static page run left ${summary.failed} failed and ${summary.errors.length} unfinished pages: ` +
                    JSON.stringify(summary)
            );
        }

        return {
            statusCode: 200,
            body: JSON.stringify(summary),
        };
    }

    async loadPublicDirectBookingWebsiteMainAddress(site, loadedSiteDomains = null) {
        if (Array.isArray(loadedSiteDomains)) {
            return selectDirectBookingWebsiteMainAddress(site, loadedSiteDomains);
        }

        try {
            const siteDomains = await this.directBookingWebsiteDomainRepository.listDomainsBySiteId(site.id);
            return selectDirectBookingWebsiteMainAddress(site, siteDomains);
        } catch (error) {
            console.error("Failed to load the main address of a direct booking website.", error);
            return null;
        }
    }

    isPublicDirectBookingWebsiteReachable(site, domain) {
        return (
            Boolean(site) &&
            site.status === "PUBLISHED" &&
            resolveDirectBookingWebsiteRuntimeDomainStatus(site, domain) === "ACTIVE"
        );
    }

    async getDirectBookingWebsiteSummaryByPropertyId(propertyId, hostId) {
        const site = await this.directBookingWebsiteSiteRepository.getSiteByPropertyIdAndHostId(propertyId, hostId);
        if (!site) {
            return null;
        }

        let domains = await this.directBookingWebsiteDomainRepository.listDomainsBySiteId(site.id);
        if (site.status === "PUBLISHED" && domains.length < 1) {
            const healedDomain = await this.resolveOrCreatePrimaryLiveDomain(site);
            domains = healedDomain ? [healedDomain] : [];
        }

        return this.buildDirectBookingWebsiteSummary(site, domains);
    }

    buildFallbackLiveDomainVerificationDetails(status) {
        return {
            activationMode: "internal",
            domainKind: "live",
            routingConfigured: status === "ACTIVE",
            activationStatus: status,
            domainSuffix: getDirectBookingWebsiteFallbackDomainSuffix(),
        };
    }

    buildSyntheticPrimaryLiveDomain(site, status = getDirectBookingWebsiteFallbackRoutingStatus()) {
        const now = Date.now();
        return {
            id: `synthetic-${site.id}`,
            siteId: site.id,
            domain: buildLiveSiteDomain(site.siteName, site.id),
            domainType: DIRECT_BOOKING_WEBSITE_DOMAIN_TYPE_FALLBACK,
            status,
            isPrimary: true,
            verificationDetails: this.buildFallbackLiveDomainVerificationDetails(status),
            lastCheckedAt: now,
            createdAt: now,
            updatedAt: now,
        };
    }

    async resolveOrCreatePrimaryLiveDomain(site) {
        if (!site?.id) {
            return null;
        }

        const existingLiveDomain = await this.directBookingWebsiteDomainRepository.getFallbackDomainBySiteId(site.id);
        if (existingLiveDomain?.domain) {
            return existingLiveDomain;
        }

        const liveDomainStatus = this.normalizeDirectBookingWebsiteDomainStatus(
            getDirectBookingWebsiteFallbackRoutingStatus()
        );
        const syntheticDomain = this.buildSyntheticPrimaryLiveDomain(site, liveDomainStatus);

        try {
            const persistedDomain = await this.directBookingWebsiteDomainRepository.ensureDomain({
                siteId: site.id,
                domain: syntheticDomain.domain,
                domainType: DIRECT_BOOKING_WEBSITE_DOMAIN_TYPE_FALLBACK,
                status: liveDomainStatus,
                isPrimary: true,
                verificationDetails: this.buildFallbackLiveDomainVerificationDetails(liveDomainStatus),
            });
            return persistedDomain || syntheticDomain;
        } catch (error) {
            console.error("Failed to heal direct booking website fallback domain.", error);
            return syntheticDomain;
        }
    }

    async resolvePublishedSiteByFallbackDomain(domainInput) {
        const normalizedDomain = normalizeDirectBookingWebsiteDomainInput(domainInput);
        const idSuffix = extractLiveSiteDomainIdSuffix(normalizedDomain);
        if (!normalizedDomain || !idSuffix) {
            return null;
        }

        const site = await this.directBookingWebsiteSiteRepository.getPublishedSiteByNormalizedIdPrefix(idSuffix);
        if (!site) {
            return null;
        }

        return buildLiveSiteDomain(site.siteName, site.id) === normalizedDomain ? site : null;
    }

    async publishDirectBookingWebsiteForDraft({ draft, hostId, propertyId, sitePropertyIds = null }) {
        const publishStartedAt = Date.now();
        const propertyDetails = await this.propertyService.getFullPropertyAttributesWithFullLocation(
            propertyId,
            { includeCalendarAvailability: true }
        );
        this.ensureDirectBookingWebsitePublishEligibility(propertyDetails);
        const sitePropertySnapshots = sitePropertyIds
            ? await this.getWebsiteSitePropertySnapshots().buildForPublish(sitePropertyIds)
            : undefined;

        const siteName = this.buildDirectBookingWebsiteName({
            draft,
            propertyDetails,
        });

        const site = await this.directBookingWebsiteSiteRepository.upsertSiteWithStaticPageOutbox({
            propertyId,
            hostId,
            siteName,
            primaryLocale: "en",
            status: "PUBLISHED",
            templateKey: draft.templateKey,
            publishedPropertySnapshot: propertyDetails,
            publishedContentOverrides: draft.publishedContentOverrides || {},
            publishedThemeOverrides: draft.publishedThemeOverrides || {},
            publishedAt: Date.now(),
            suspendedAt: null,
            sitePropertySnapshots,
        });

        const liveDomainStatus = this.normalizeDirectBookingWebsiteDomainStatus(
            getDirectBookingWebsiteFallbackRoutingStatus()
        );
        const existingLiveDomain = await this.directBookingWebsiteDomainRepository.getFallbackDomainBySiteId(site.id);
        const liveDomain = await this.directBookingWebsiteDomainRepository.ensureDomain({
            siteId: site.id,
            domain: existingLiveDomain?.domain || buildLiveSiteDomain(site.siteName, site.id),
            domainType: DIRECT_BOOKING_WEBSITE_DOMAIN_TYPE_FALLBACK,
            status: liveDomainStatus,
            isPrimary: true,
            verificationDetails: this.buildFallbackLiveDomainVerificationDetails(liveDomainStatus),
        });

        await this.recordStandaloneWebsiteEventSafely({
            draftId: draft.id,
            propertyId,
            hostId,
            eventType: "WEBSITE_SITE_PUBLISHED",
            payload: {
                templateKey: draft.templateKey,
                siteId: site.id,
                domain: liveDomain?.domain || "",
                domainStatus: liveDomain?.status || liveDomainStatus,
                durationMs: Date.now() - publishStartedAt,
            },
        });

        const persistedSiteSummary = await this.getDirectBookingWebsiteSummaryByPropertyId(propertyId, hostId);
        if (persistedSiteSummary) {
            return persistedSiteSummary;
        }

        return this.buildDirectBookingWebsiteSummary(site, liveDomain ? [liveDomain] : []);
    }

    createWebsiteUnpublisher() {
        return new WebsiteUnpublisher({
            siteRepository: this.directBookingWebsiteSiteRepository,
            domainRepository: this.directBookingWebsiteDomainRepository,
            eventRepository: this.directBookingWebsiteEventRepository,
        });
    }

    async unpublishDirectBookingWebsiteSummary({ site, draft, hostId, propertyId }) {
        const { site: nextSite, liveDomain } = await this.createWebsiteUnpublisher().takeDown({
            site,
            draftId: draft?.id || null,
            hostId,
            propertyId,
        });
        const allDomains = liveDomain
            ? [liveDomain]
            : await this.directBookingWebsiteDomainRepository.listDomainsBySiteId(site.id);

        return this.buildDirectBookingWebsiteSummary(nextSite, allDomains);
    }

    isWebsiteDraftClientError(error) {
        return (
            error?.message?.startsWith("Missing propertyId") ||
            error?.message?.startsWith("Missing draftId") ||
            error?.message?.startsWith("Missing eventType") ||
            error?.message?.startsWith("Missing templateKey") ||
            error?.message?.includes("must be a plain object") ||
            error?.message?.startsWith("siteProperties ") ||
            error?.message?.includes("deleteReasons must be an array") ||
            error?.message?.includes("Unsupported website eventType") ||
            error?.message?.includes("Listing data could not be loaded for this live site.") ||
            error?.message?.includes("website site status must be") ||
            error?.message?.includes("website domain status must be") ||
            error?.message?.includes("payload.flowId") ||
            error?.message?.includes("payload.attemptId") ||
            error?.message?.includes("payload.durationMs") ||
            error?.message?.includes("payload.surface") ||
            error?.message?.includes("payload.viewport")
        );
    }

    badRequest(message) {
        return {
            statusCode: 400,
            headers: responseHeaders,
            body: JSON.stringify({ message }),
        };
    }

    websiteServerError(message = "We could not complete this website request. Please try again.") {
        return {
            statusCode: 500,
            headers: draftResponseHeaders,
            body: JSON.stringify({ message }),
        };
    }

    websiteFailureResponse(error) {
        if (error instanceof Unauthorized || error instanceof Forbidden) {
            return {
                statusCode: error.statusCode,
                headers: draftResponseHeaders,
                body: JSON.stringify({ message: error.message }),
            };
        }
        return this.websiteServerError();
    }

    async recordStandaloneWebsiteEventSafely(eventInput) {
        try {
            await this.directBookingWebsiteEventRepository.recordEvent(eventInput);
        } catch (error) {
            console.error("Failed to record direct booking website event.", error);
        }
    }

    async recordPublicWebsiteAnalyticsEvent({ draftId, siteId, domain, eventType, payload }) {
        const normalizedDraftId = cleanWebsiteText(draftId);
        if (normalizedDraftId) {
            const draft = await this.directBookingWebsiteDraftRepository.getDraftById(normalizedDraftId);
            if (!draft || draft.status === "SUSPENDED") {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website analytics target not found." }),
                };
            }

            await this.directBookingWebsiteEventRepository.recordEvent({
                draftId: draft.id,
                propertyId: draft.propertyId,
                hostId: draft.hostId,
                eventType,
                payload,
            });

            return null;
        }

        const normalizedSiteId = cleanWebsiteText(siteId);
        if (normalizedSiteId) {
            const site = await this.directBookingWebsiteSiteRepository.getSiteById(normalizedSiteId);
            if (!site || site.status === "SUSPENDED") {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website analytics target not found." }),
                };
            }

            await this.directBookingWebsiteEventRepository.recordEvent({
                draftId: null,
                propertyId: site.propertyId,
                hostId: site.hostId,
                eventType,
                payload: {
                    ...payload,
                    siteId: site.id,
                    domain: normalizeDirectBookingWebsiteDomainInput(domain),
                },
            });

            return null;
        }

        return this.badRequest("Missing website analytics target.");
    }

    async recordHostWebsiteAnalyticsEvent({ event, propertyId, draftId, eventType, payload }) {
        if (!propertyId) {
            return this.badRequest("Missing propertyId.");
        }

        const accessToken = event.headers.Authorization || event.headers.authorization;
        const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
        await this.authManager.authorizeOwnerRequest(accessToken, propertyId);

        const existingDraft = await this.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId(propertyId, hostId);

        await this.directBookingWebsiteEventRepository.recordEvent({
            draftId: existingDraft?.id || draftId || null,
            propertyId,
            hostId,
            eventType,
            payload,
        });

        return null;
    }

    // -------------------------
    // PATCH /property
    // -------------------------
    async activateProperty(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId || eventBody.property;
            const requestedStatus = typeof eventBody.status === "string" ? eventBody.status.toUpperCase() : null;

            if (!propertyId || typeof propertyId !== "string") {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }
            if (requestedStatus && !HOST_REQUESTABLE_STATUSES.includes(requestedStatus)) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Invalid property status." })
                };
            }

            const actorId = await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            // No status (the legacy body) and ACTIVE both mean "go live", which only submits for review.
            const property = await this.propertyService.requestHostStatusChange(
                propertyId,
                requestedStatus,
                { actorId }
            );
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({ status: property.status })
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.statusCode ? error.message : "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // POST /property/review/approve
    // -------------------------
    async approveProperty(event) {
        return await this.reviewProperty(event, "approve");
    }

    // -------------------------
    // POST /property/review/reject
    // -------------------------
    async rejectProperty(event) {
        return await this.reviewProperty(event, "reject");
    }

    async getReviewAccess(event) {
        return await this.respondToReviewRead(async () => ({
            allowed: await this.authManager.checkReviewAdminAccess(this.getAuthorizationHeader(event)),
        }));
    }

    async getReviewQueue(event) {
        return await this.respondToReviewRead(async () => {
            await this.authManager.authorizeReviewAdminRequest(this.getAuthorizationHeader(event));
            const query = event.queryStringParameters || {};
            return await this.propertyService.getReviewQueue({ cursor: query.cursor, limit: query.limit });
        });
    }

    async getReviewDetail(event) {
        return await this.respondToReviewRead(async () => {
            await this.authManager.authorizeReviewAdminRequest(this.getAuthorizationHeader(event));
            const propertyId = String(event.queryStringParameters?.propertyId ?? "").trim();
            if (!propertyId) {
                throw new TypeException("Missing propertyId.");
            }
            return await this.propertyService.getFullPropertyForReview(propertyId);
        });
    }

    getAuthorizationHeader(event) {
        return event.headers?.Authorization || event.headers?.authorization;
    }

    async respondToReviewRead(read) {
        try {
            return { statusCode: 200, headers: reviewReadResponseHeaders, body: JSON.stringify(await read()) };
        } catch (error) {
            if (error.statusCode !== 401) {
                console.error(error);
            }
            return {
                statusCode: error.statusCode || 500,
                headers: reviewReadResponseHeaders,
                body: JSON.stringify({
                    message: error.statusCode ? error.message : "Something went wrong, please contact support.",
                }),
            };
        }
    }

    async reviewProperty(event, action) {
        try {
            const accessToken = event.headers?.Authorization || event.headers?.authorization;
            const reviewerId = await this.authManager.authorizeReviewAdminRequest(accessToken);

            let eventBody;
            try {
                eventBody = JSON.parse(event.body || "{}");
            } catch {
                return this.badRequest("Request body must be valid JSON.");
            }
            const propertyId = typeof eventBody?.propertyId === "string" ? eventBody.propertyId.trim() : "";
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            const updatedAt = eventBody.updatedAt;
            if (!Number.isSafeInteger(updatedAt) || updatedAt < 0) {
                return this.badRequest("updatedAt must be the property's last update time in milliseconds.");
            }
            if (action === "approve" && Object.hasOwn(eventBody, "reason")) {
                return this.badRequest("An approval takes no reason.");
            }

            const review = { actorId: reviewerId, expectedUpdatedAt: updatedAt };
            const property =
                action === "approve"
                    ? await this.propertyService.approveProperty(propertyId, review)
                    : await this.propertyService.rejectProperty(propertyId, { ...review, reason: eventBody.reason });

            console.info(
                JSON.stringify({ event: "property_review", action, reviewerId, propertyId, status: property.status })
            );
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({ propertyId, status: property.status, updatedAt: property.updatedAt }),
            };
        } catch (error) {
            console.error(error);
            const hasStatusCode = Boolean(error.statusCode);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify({
                    message: hasStatusCode ? error.message : "Something went wrong, please contact support.",
                    ...(hasStatusCode && PUBLIC_REVIEW_ERROR_CODES.has(error.code) ? { code: error.code } : {}),
                }),
            };
        }
    }

    // -------------------------
    // GET /property/hostDashboard/all
    // -------------------------
    async getFullOwnedProperties(event) {
        try {
            const accessToken = event.headers.Authorization;
            const userId = await this.authManager.authorizeGroupRequest(accessToken, "Host")
            const properties = await this.propertyService.getFullPropertiesByHostId(userId)
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/hostDashboard/byHostId
    // -------------------------
    async getFullOwnedPropertiesByHostId(event) {
        try {
            const accessToken = event.headers.Authorization;
            const hostId = event.queryStringParameters?.hostId;
            if (!hostId) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify("hostId query parameter is required.")
                };
            }
            await this.authManager.authorizeHostOrCoHostRequest(accessToken, hostId);
            const properties = await this.propertyService.getFullPropertiesByHostId(hostId);
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            };
        } catch (error) {
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            };
        }
    }

    // -------------------------
    // GET /property/hostDashboard/single
    // -------------------------
    async getFullOwnedPropertyById(event) {
        try {
            const propertyId = event.queryStringParameters?.property;
            if (!propertyId) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify("property query parameter is required."),
                };
            }
            await this.authManager.authorizePropertyOwnerOrCoHostRequest(event.headers.Authorization, propertyId);
            const property = await this.propertyService.getFullPropertyByIdAsHost(propertyId);
            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(property)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/bookingEngine/byType
    // -------------------------
    async getActivePropertiesCardByType(event) {
        try {
            const type = event.queryStringParameters.type;
            if (type) {
                await this.propertyService.validatePropertyType(type);
            } else {
                throw new NotFoundException("No property type found.")
            }
            const properties = await this.propertyService.getActivePropertyCardsByType(type);
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/bookingEngine/all
    // -------------------------
    async getActivePropertiesCard(event) {
        try {
            const lastEvaluatedKey = {
                createdAt: parseFloat(event.queryStringParameters?.lastEvaluatedKeyCreatedAt),
                id: event.queryStringParameters?.lastEvaluatedKeyId
            }
            const properties = await this.propertyService.getActivePropertyCards(lastEvaluatedKey);
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/pricing/saving-config
    // -------------------------
    async getPricingSavingConfig(event) {
        try {
            const config = await this.propertyService.getPricingSavingConfig();
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(config)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/bookingEngine/country
    // -------------------------
    async getActivePropertiesCardByCountry(event) {
        try {
            const country = event.queryStringParameters.country;
            const lastEvaluatedKey = {
                createdAt: parseFloat(event.queryStringParameters?.lastEvaluatedKeyCreatedAt),
                id: event.queryStringParameters?.lastEvaluatedKeyId
            }
            const properties = await this.propertyService.getActivePropertyCardsByCountry(country, lastEvaluatedKey)
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/bookingEngine/byHostId
    // -------------------------
    async getActivePropertiesCardByHostId(event) {
        try {
            const hostId = event.queryStringParameters.hostId;
            const properties = await this.propertyService.getActivePropertyCardsByHostId(hostId)
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/bookingEngine/set
    // -------------------------
    async getActivePropertiesCardById(event) {
        try {
            const propertyIds = event.queryStringParameters.properties.split(",");
            if (propertyIds.length > 12) {
                throw new Error("You may only request 12 properties.")
            }
            const properties = await Promise.all(
                propertyIds.map(async propertyId => await this.propertyService.getActivePropertyCardById(propertyId))
            );
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(properties)
            }
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/bookingEngine/listingDetails
    // -------------------------
    async getFullActivePropertyById(event) {
        try {
            const propertyId = event.queryStringParameters.property;
            const property = await this.propertyService.getFullActivePropertyById(propertyId)
            const hostId = property.property.hostId
            const userInfo = await this.authManager.getUserInfoFromId(hostId);
            property.property.username = userInfo.userName;
            property.property.familyname = userInfo.familyName;

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(property)
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }
    // -------------------------
    // GET /property/bookingEngine/booking
    // -------------------------
    async getFullPropertyByBookingId(event) {
        try {
            const bookingId = event.queryStringParameters.bookingId;
            await this.authManager.authorizeBookingGuestRequest(event.headers.Authorization, bookingId);
            const property = await this.propertyService.getFullPropertyByBookingId(bookingId);
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(property)
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // DELETE /property
    // -------------------------
    async delete(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId || eventBody.property;
            const reasons = Array.isArray(eventBody.reasons) ? eventBody.reasons : [];

            if (!propertyId || typeof propertyId !== "string") {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }

            const ownerId = await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const deletionResult = await this.propertyService.deleteProperty(propertyId, {
                reasons,
                actorId: ownerId,
            });
            if (deletionResult?.result === "archived") {
                return {
                    statusCode: 200,
                    headers: responseHeaders,
                    body: JSON.stringify({
                        result: "archived",
                        propertyId,
                        message: "Listing has booking history and was archived.",
                    }),
                };
            }
            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // POST /property/website/event
    // -------------------------
    async recordWebsiteAnalyticsEvent(event) {
        try {
            const eventBody = JSON.parse(event.body || "{}");
            const eventType = String(eventBody.eventType || "").trim().toUpperCase();
            const propertyId = String(eventBody.propertyId || eventBody.property || "").trim();
            const draftId = String(eventBody.draftId || eventBody.draft || "").trim();
            const siteId = String(eventBody.siteId || eventBody.site || "").trim();
            const domain = normalizeDirectBookingWebsiteDomainInput(eventBody.domain || eventBody.host || "");
            const payload = this.parseWebsiteAnalyticsPayload(eventBody.payload);

            if (!eventType) {
                return this.badRequest("Missing eventType.");
            }

            const normalizedPayload = this.normalizeWebsiteAnalyticsPayload(eventType, payload);
            const earlyResponse = WEBSITE_PUBLIC_ANALYTICS_EVENT_TYPES.has(eventType)
                ? await this.recordPublicWebsiteAnalyticsEvent({
                    draftId,
                    siteId,
                    domain,
                    eventType,
                    payload: normalizedPayload,
                })
                : await this.recordHostWebsiteAnalyticsEvent({
                    event,
                    propertyId,
                    draftId,
                    eventType,
                    payload: normalizedPayload,
                });

            if (earlyResponse) {
                return earlyResponse;
            }

            return {
                statusCode: 204,
                headers: draftResponseHeaders,
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // POST /property/website/draft
    // -------------------------
    async upsertWebsiteDraft(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");

            const propertyId = String(eventBody.propertyId || eventBody.property || "").trim();
            const templateKey = String(eventBody.templateKey || "").trim();
            const status = String(eventBody.status || "DRAFT").trim().toUpperCase();
            const contentOverrides = this.parseWebsiteOverridePayload(eventBody.contentOverrides, "contentOverrides");
            const themeOverrides = this.parseWebsiteOverridePayload(eventBody.themeOverrides, "themeOverrides");
            const publishedContentOverrides = this.parseOptionalWebsiteOverridePayload(
                eventBody.publishedContentOverrides,
                "publishedContentOverrides"
            );
            const publishedThemeOverrides = this.parseOptionalWebsiteOverridePayload(
                eventBody.publishedThemeOverrides,
                "publishedThemeOverrides"
            );
            const buildCompletion = this.parseOptionalWebsiteBuildCompletionPayload(
                eventBody.buildCompletion
            );

            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            if (!templateKey) {
                return this.badRequest("Missing templateKey.");
            }

            const checkedContentOverrides = withNormalizedSiteProperties(contentOverrides, propertyId);
            const checkedPublishedContentOverrides = withNormalizedSiteProperties(publishedContentOverrides, propertyId);
            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const existingDraft = await this.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId(propertyId, hostId);
            await this.authorizeSitePropertyOwners(
                hostId,
                propertyId,
                [checkedContentOverrides, checkedPublishedContentOverrides],
                [existingDraft?.contentOverrides, existingDraft?.publishedContentOverrides]
            );

            const draft = await this.directBookingWebsiteDraftRepository.upsertDraft({
                hostId,
                propertyId,
                templateKey,
                status,
                contentOverrides: checkedContentOverrides,
                themeOverrides,
                publishedContentOverrides: checkedPublishedContentOverrides,
                publishedThemeOverrides,
            });

            const shouldTrackLiveSiteUpdate =
                publishedContentOverrides !== undefined || publishedThemeOverrides !== undefined;

            await this.recordStandaloneWebsiteEventSafely({
                draftId: draft?.id || existingDraft?.id || null,
                propertyId,
                hostId,
                eventType: existingDraft ? "WEBSITE_DRAFT_SAVED" : "WEBSITE_DRAFT_CREATED",
                payload: {
                    templateKey,
                    status,
                },
            });

            if (shouldTrackLiveSiteUpdate) {
                await this.recordStandaloneWebsiteEventSafely({
                    draftId: draft?.id || existingDraft?.id || null,
                    propertyId,
                    hostId,
                    eventType: "LIVE_SITE_UPDATED",
                    payload: {
                        templateKey,
                        status,
                    },
                });
            }

            if (buildCompletion) {
                await this.recordStandaloneWebsiteEventSafely({
                    draftId: draft?.id || existingDraft?.id || null,
                    propertyId,
                    hostId,
                    eventType: "WEBSITE_BUILD_SUCCEEDED",
                    payload: {
                        attemptId: buildCompletion.attemptId,
                        flowId: buildCompletion.flowId,
                        templateKey: buildCompletion.templateKey || templateKey,
                        durationMs: buildCompletion.durationMs,
                        phase: buildCompletion.phase || "persist_draft",
                    },
                });
            }

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(draft),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // GET /property/website/drafts
    // -------------------------
    async getWebsiteDrafts(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const drafts = await this.directBookingWebsiteDraftRepository.listDraftsByHostId(hostId);
            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(drafts),
            };
        } catch (error) {
            console.error(error);
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // GET /property/website/draft
    // -------------------------
    async getWebsiteDraftByPropertyId(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const propertyId = String(event.queryStringParameters?.property || event.queryStringParameters?.propertyId || "").trim();
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const draft = await this.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId(propertyId, hostId);
            if (!draft) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website draft not found." }),
                };
            }

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(draft),
            };
        } catch (error) {
            console.error(error);
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // GET /property/website/kpis
    // -------------------------
    async getWebsiteKpis(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const summary = await this.directBookingWebsiteEventRepository.getGlobalKpiSummary();

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(summary),
            };
        } catch (error) {
            console.error(error);
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // GET /property/website/site
    // -------------------------
    async getWebsiteSiteByPropertyId(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const propertyId = String(event.queryStringParameters?.property || event.queryStringParameters?.propertyId || "").trim();

            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const siteSummary = await this.getDirectBookingWebsiteSummaryByPropertyId(propertyId, hostId);
            if (!siteSummary) {
                return {
                    statusCode: 200,
                    headers: draftResponseHeaders,
                    body: JSON.stringify(null),
                };
            }

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(siteSummary),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // POST /property/website/site/publish
    // -------------------------
    async publishWebsiteSite(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = String(eventBody.propertyId || eventBody.property || "").trim();

            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const draft = await this.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId(propertyId, hostId);
            if (!draft) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website draft not found." }),
                };
            }

            const sitePropertyIds = await this.getWebsiteSitePropertySnapshots().listForPublish({
                hostId,
                mainPropertyId: propertyId,
                overrides: draft.publishedContentOverrides,
            });
            if (sitePropertyIds) {
                await this.authorizeSitePropertyOwners(hostId, propertyId, [draft.publishedContentOverrides]);
            }
            const siteSummary = await this.publishDirectBookingWebsiteForDraft({
                draft,
                hostId,
                propertyId,
                sitePropertyIds,
            });

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(siteSummary),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            if (
                error instanceof WebsitePublishConflictError ||
                error instanceof WebsitePublishNotAllowedError ||
                error instanceof WebsiteSitePropertyNotAllowedError
            ) {
                return {
                    statusCode: error.statusCode,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ code: error.code, message: error.message }),
                };
            }
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // POST /property/website/site/unpublish
    // -------------------------
    async unpublishWebsiteSite(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = String(eventBody.propertyId || eventBody.property || "").trim();

            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const site = await this.directBookingWebsiteSiteRepository.getSiteByPropertyIdAndHostId(propertyId, hostId);
            if (!site) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website site record not found." }),
                };
            }

            const draft = await this.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId(propertyId, hostId);
            const siteSummary = await this.unpublishDirectBookingWebsiteSummary({
                site,
                draft,
                hostId,
                propertyId,
            });

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(siteSummary),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // GET /property/website/public/resolve
    // -------------------------
    async resolvePublicWebsiteSite(event) {
        try {
            const requestedDomain = this.resolveRequestedStandaloneWebsiteDomain(event);
            if (!requestedDomain) {
                return this.badRequest("Missing website domain.");
            }

            const resolutionResult = await this.resolvePublicDirectBookingWebsiteByDomain(requestedDomain);
            if (!resolutionResult || !this.isPublicDirectBookingWebsiteReachable(resolutionResult.site, resolutionResult.domain)) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Published website not found." }),
                };
            }

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(this.buildPublicDirectBookingWebsiteResolution(
                    resolutionResult.site,
                    resolutionResult.domain
                )),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            return this.websiteServerError();
        }
    }

    // -------------------------
    // GET /property/website/public/render
    // -------------------------
    async getPublicWebsiteRenderModel(event) {
        try {
            const siteId = cleanWebsiteText(
                event.queryStringParameters?.site ||
                event.queryStringParameters?.siteId
            );
            const requestedDomain = this.resolveRequestedStandaloneWebsiteDomain(event);
            const isInternalSiteRender = Boolean(siteId);

            let resolutionResult = null;
            if (requestedDomain) {
                resolutionResult = await this.resolvePublicDirectBookingWebsiteByDomain(requestedDomain);
            } else if (siteId) {
                resolutionResult = await this.getPublicRenderableDirectBookingWebsiteById(siteId);
            } else {
                return this.badRequest("Missing website siteId or domain.");
            }

            const canRenderPublishedSite = isInternalSiteRender
                ? Boolean(resolutionResult?.site) &&
                    resolutionResult.site.status === "PUBLISHED" &&
                    Boolean(resolutionResult?.domain?.domain)
                : this.isPublicDirectBookingWebsiteReachable(resolutionResult?.site, resolutionResult?.domain);

            if (!resolutionResult || !canRenderPublishedSite) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Published website not found." }),
                };
            }

            if (siteId && resolutionResult.site.id !== siteId) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Published website not found." }),
                };
            }

            const requestedSitePropertySlug = cleanWebsiteText(event.queryStringParameters?.siteProperty).toLowerCase();
            if (requestedSitePropertySlug) {
                return await this.servePublicWebsiteSiteProperty(resolutionResult.site, requestedSitePropertySlug);
            }

            await this.recordStandaloneWebsiteEventSafely({
                draftId: null,
                propertyId: resolutionResult.site.propertyId,
                hostId: resolutionResult.site.hostId,
                eventType: "PUBLIC_SITE_OPENED",
                payload: {
                    siteId: resolutionResult.site.id,
                    domain: resolutionResult.domain?.domain || requestedDomain,
                    templateKey: resolutionResult.site.templateKey,
                    surface: "live",
                },
            });

            const [propertySnapshot, primaryDomain, host, siteSettings] = await Promise.all([
                this.buildPublicPropertySnapshotForWebsiteRender(resolutionResult.site),
                this.loadPublicDirectBookingWebsiteMainAddress(resolutionResult.site, resolutionResult.siteDomains),
                this.loadPublicWebsiteHostSafely(resolutionResult.site),
                this.getWebsiteElitePageSettings().servePublicSiteSettings({
                    hostId: resolutionResult.site.hostId,
                    overrides: resolutionResult.site.publishedContentOverrides,
                }),
            ]);
            const contentOverrides = siteSettings.overrides;
            const servedSiteProperties = await this.getWebsiteSitePropertySnapshots().serveForRender({
                site: resolutionResult.site,
                overrides: contentOverrides,
            });
            const siteProperties =
                event.queryStringParameters?.siteProperties === SITE_PROPERTY_CARDS_VIEW
                    ? toSitePropertyCards(servedSiteProperties)
                    : servedSiteProperties;

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(this.buildPublicDirectBookingWebsiteRenderPayload(
                    resolutionResult.site,
                    resolutionResult.domain,
                    propertySnapshot,
                    primaryDomain,
                    servePublicWebsiteHostForSite(host, contentOverrides),
                    contentOverrides,
                    siteProperties,
                    siteSettings.allowsEliteSiteFeatures
                )),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            return this.websiteServerError();
        }
    }

    async servePublicWebsiteSiteProperty(site, slug) {
        const siteSettings = await this.getWebsiteElitePageSettings().servePublicSiteSettings({
            hostId: site.hostId,
            overrides: site.publishedContentOverrides,
        });
        const served = await this.getWebsiteSitePropertySnapshots().serveOrFail({
            site,
            overrides: siteSettings.overrides,
        });
        const property = served.find((entry) => !entry.isMainProperty && entry.slug === slug);
        if (!property) {
            return { statusCode: 404, headers: draftResponseHeaders, body: JSON.stringify(SITE_PROPERTY_NOT_FOUND) };
        }
        const { propertyId, propertySnapshot } = property;
        return {
            statusCode: 200,
            headers: draftResponseHeaders,
            body: JSON.stringify({ siteProperty: { propertyId, slug, propertySnapshot } }),
        };
    }

    // -------------------------
    // POST /property/website/public/quote
    // -------------------------
    async createPublicWebsiteQuote(event) {
        const requestId = cleanWebsiteText(event?.requestContext?.requestId) || randomUUID();
        let site = null;
        let quotedPropertyId = null;
        try {
            let requestBody = null;
            try {
                requestBody = JSON.parse(event?.body || "");
            } catch {
                requestBody = null;
            }
            if (!requestBody || typeof requestBody !== "object" || Array.isArray(requestBody)) {
                return this.websiteQuoteErrorResponse(400, "invalid_request", "A JSON object request body is required.", requestId);
            }

            const siteId = cleanWebsiteText(requestBody.siteId);
            if (!siteId) {
                return this.websiteQuoteErrorResponse(400, "invalid_request", "siteId is required.", requestId);
            }
            const requestedPropertyId = requestBody.propertyId ?? null;
            if (requestedPropertyId !== null && (typeof requestedPropertyId !== "string" || !requestedPropertyId.trim())) {
                return this.websiteQuoteErrorResponse(400, "invalid_request", "propertyId must be a non-empty string.", requestId);
            }
            const requestedPropertyIds = requestBody.propertyIds ?? null;
            const batchPropertyIds = requestedPropertyIds === null ? null : parseWebsiteQuotePropertyIds(requestedPropertyIds);
            if (requestedPropertyIds !== null && (requestedPropertyId !== null || batchPropertyIds === null)) {
                const message = `propertyIds must list 1 to ${MAX_WEBSITE_QUOTE_PROPERTY_IDS} different property ids, without propertyId.`;
                return this.websiteQuoteErrorResponse(400, "invalid_request", message, requestId);
            }

            site = await this.directBookingWebsiteSiteRepository.getSiteById(siteId);
            if (!site) {
                return this.websiteQuoteErrorResponse(404, "site_not_found", "No website was found for this request.", requestId);
            }
            if (site.status === "SUSPENDED") {
                return this.websiteQuoteErrorResponse(410, "site_suspended", "This website is no longer available.", requestId);
            }
            if (site.status !== "PUBLISHED") {
                return this.websiteQuoteErrorResponse(409, "site_not_published", "This website is not published.", requestId);
            }

            if (batchPropertyIds) {
                return await this.createPublicWebsiteQuoteBatch({ site, propertyIds: batchPropertyIds, requestBody, requestId });
            }
            const quoted = await this.resolveWebsiteQuoteProperty(site, requestedPropertyId);
            quotedPropertyId = quoted.propertyId;
            return await this.quoteWebsiteProperty({
                site,
                quotedPropertyId,
                houseRules: quoted.houseRules,
                requestBody,
                requestId,
            });
        } catch (error) {
            return this.websiteQuoteFailureResponse({ error, site, quotedPropertyId, requestId });
        }
    }

    async createPublicWebsiteQuoteBatch({ site, propertyIds, requestBody, requestId }) {
        const servedOthers = await this.readServedOtherPropertiesForQuote({ site, propertyIds });
        const answers = new Map();
        let nextIndex = 0;
        let isPastDeadline = false;
        const quoteWaiting = async () => {
            while (nextIndex < propertyIds.length) {
                if (isPastDeadline) {
                    return;
                }
                const propertyId = propertyIds[nextIndex];
                nextIndex += 1;
                answers.set(propertyId, await this.quoteWebsiteBatchEntry({ site, propertyId, servedOthers, requestBody, requestId }));
            }
        };
        let deadlineTimer;
        const deadline = new Promise((resolve) => {
            deadlineTimer = setTimeout(resolve, WEBSITE_QUOTE_BATCH_TIMEOUT_MS);
        });
        await Promise.race([Promise.all(Array.from({ length: SITE_PROPERTY_LOAD_BATCH_SIZE }, quoteWaiting)), deadline]);
        clearTimeout(deadlineTimer);
        isPastDeadline = true;

        const slow = new WebsiteQuoteError(WEBSITE_QUOTE_ERROR_CODES.PRICING_SERVICE_UNAVAILABLE, WEBSITE_QUOTE_SLOW_MESSAGE);
        const quotes = [];
        for (const propertyId of propertyIds) {
            quotes.push(
                answers.get(propertyId) ??
                    toWebsiteQuoteBatchEntry(
                        propertyId,
                        await this.websiteQuoteFailureResponse({ error: slow, site, quotedPropertyId: propertyId, requestId })
                    )
            );
        }
        return { statusCode: 200, headers: draftResponseHeaders, body: JSON.stringify({ siteId: site.id, quotes }) };
    }

    async quoteWebsiteBatchEntry({ site, propertyId, servedOthers, requestBody, requestId }) {
        if (propertyId === site.propertyId || servedOthers?.has(propertyId)) {
            const houseRules = publishedHouseRulesOf(site, propertyId, servedOthers);
            const response = await this.quoteWebsiteProperty({ site, quotedPropertyId: propertyId, houseRules, requestBody, requestId });
            return toWebsiteQuoteBatchEntry(propertyId, response);
        }
        const isUnreadable = servedOthers === null && listsOtherSiteProperty(site.publishedContentOverrides, site.propertyId, propertyId);
        const error = isUnreadable ? websiteSitePropertiesUnreadableError() : websiteQuotePropertyNotFoundError();
        const quotedPropertyId = isUnreadable ? propertyId : null;
        return toWebsiteQuoteBatchEntry(propertyId, await this.websiteQuoteFailureResponse({ error, site, quotedPropertyId, requestId }));
    }

    async readServedOtherPropertiesForQuote({ site, propertyIds }) {
        try {
            return await this.getWebsiteSitePropertySnapshots().listServedOtherProperties({ site, propertyIds });
        } catch (error) {
            console.error(`[WebsiteQuote] site ${site.id} answers its other properties as unavailable: they could not be read.`, error);
            return null;
        }
    }

    async quoteWebsiteProperty({ site, quotedPropertyId, houseRules, requestBody, requestId }) {
        try {
            const quotedPropertyFields = otherQuotedPropertyFields(site, quotedPropertyId);
            const sessionId = cleanWebsiteText(requestBody.session?.sessionId) || null;
            await this.recordStandaloneWebsiteEventSafely({
                draftId: null,
                propertyId: site.propertyId,
                hostId: site.hostId,
                eventType: "SITE_QUOTE_REQUESTED",
                payload: {
                    requestId,
                    siteId: site.id,
                    ...quotedPropertyFields,
                    sessionId,
                    checkIn: requestBody.checkIn ?? null,
                    checkOut: requestBody.checkOut ?? null,
                    guests: requestBody.guests ?? null,
                },
            });

            const quote = await this.getWebsiteQuoteService().createQuote({
                siteId: site.id,
                propertyId: quotedPropertyId,
                checkIn: requestBody.checkIn,
                checkOut: requestBody.checkOut,
                guests: requestBody.guests,
                currency: requestBody.currency,
                houseRules,
            });

            await this.recordStandaloneWebsiteEventSafely({
                draftId: null,
                propertyId: site.propertyId,
                hostId: site.hostId,
                eventType: "SITE_QUOTE_RETURNED",
                payload: {
                    requestId,
                    siteId: site.id,
                    ...quotedPropertyFields,
                    sessionId,
                    quoteId: quote.quoteId,
                    nights: quote.nights,
                    total: quote.priceBreakdown?.total ?? null,
                },
            });

            console.log(JSON.stringify({
                scope: "websiteQuote",
                outcome: "returned",
                requestId,
                siteId: site.id,
                propertyId: quotedPropertyId,
                quoteId: quote.quoteId,
            }));
            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify(quote),
            };
        } catch (error) {
            return this.websiteQuoteFailureResponse({ error, site, quotedPropertyId, requestId });
        }
    }

    async websiteQuoteFailureResponse({ error, site, quotedPropertyId, requestId }) {
        if (error instanceof WebsiteQuoteError) {
            if (site && WEBSITE_QUOTE_CONFLICT_ERROR_CODES.has(error.code)) {
                await this.recordStandaloneWebsiteEventSafely({
                    draftId: null,
                    propertyId: site.propertyId,
                    hostId: site.hostId,
                    eventType: "SITE_QUOTE_CONFLICTED",
                    payload: { requestId, siteId: site.id, ...otherQuotedPropertyFields(site, quotedPropertyId), code: error.code },
                });
            }
            console.log(JSON.stringify({
                scope: "websiteQuote",
                outcome: error.code,
                requestId,
                siteId: site?.id ?? null,
                propertyId: quotedPropertyId ?? site?.propertyId ?? null,
            }));
            return this.websiteQuoteErrorResponse(error.statusCode, error.code, error.message, requestId);
        }
        console.error("Website quote request failed.", error);
        return this.websiteQuoteErrorResponse(500, "internal_error", "We could not complete this quote request. Please try again.", requestId);
    }

    // -------------------------
    // GET /property/website/domains
    // -------------------------
    async listWebsiteDomains(event) {
        return this.handleWebsiteDomainRequest(event, async ({ site }) => {
            const customDomain = await this.directBookingWebsiteDomainRepository.getCustomDomainBySiteId(site.id);
            if (isCustomDomainSyncable(customDomain)) {
                await this.refreshWebsiteCustomDomainSafely({ site, customDomain });
            }

            return this.buildWebsiteDomainsResponse(site);
        });
    }

    async buildWebsiteDomainsResponse(site, domains = null) {
        const siteDomains = domains || (await this.directBookingWebsiteDomainRepository.listDomainsBySiteId(site.id));
        const summary = this.buildDirectBookingWebsiteSummary(site, siteDomains);
        return {
            statusCode: 200,
            body: { siteId: site.id, domains: summary.domains.map((domainEntry) => toHostWebsiteDomainView(domainEntry)) },
        };
    }

    async readWebsiteDomainsAfterChange(site) {
        try {
            return await this.directBookingWebsiteDomainRepository.listDomainsBySiteId(site.id);
        } catch (error) {
            console.error(`[CustomDomain] domain list read failed after a completed change (site ${site.id}).`, error);
            throw new WebsiteCustomDomainError(
                WEBSITE_CUSTOM_DOMAIN_ERROR_CODES.DOMAINS_UNAVAILABLE,
                "The request completed, but the domain list could not be reloaded. Check again to see the current state.",
                { cause: error }
            );
        }
    }

    // -------------------------
    // POST /property/website/domains
    // -------------------------
    async createWebsiteDomain(event) {
        return this.handleWebsiteDomainRequest(event, async ({ site, body }) => {
            const domain = cleanWebsiteText(body.domain);
            if (!domain) {
                throw new WebsiteCustomDomainError(WEBSITE_CUSTOM_DOMAIN_ERROR_CODES.INVALID_DOMAIN, "domain is required.");
            }

            const record = await this.getWebsiteCustomDomainService().requestCustomDomain({ site, domain });
            return { statusCode: 201, body: { domain: toHostWebsiteDomainView(record) } };
        });
    }

    // -------------------------
    // POST /property/website/domains/verify
    // -------------------------
    async verifyWebsiteDomain(event) {
        return this.handleWebsiteDomainRequest(event, async ({ site }) => {
            await this.getWebsiteCustomDomainService().syncCustomDomain({ site });
            return this.buildWebsiteDomainsResponse(site, await this.readWebsiteDomainsAfterChange(site));
        });
    }

    // -------------------------
    // DELETE /property/website/domains?siteId=&domain=
    // -------------------------
    async removeWebsiteDomain(event) {
        return this.handleWebsiteDomainRequest(event, async ({ site, body }) => {
            const domain = cleanWebsiteText(event?.queryStringParameters?.domain || body.domain);
            if (!domain) {
                throw new WebsiteCustomDomainError(WEBSITE_CUSTOM_DOMAIN_ERROR_CODES.INVALID_DOMAIN, "domain is required.");
            }

            await this.getWebsiteCustomDomainService().removeCustomDomain({ site, domain });
            return this.buildWebsiteDomainsResponse(site, await this.readWebsiteDomainsAfterChange(site));
        });
    }

    async promoteWebsiteDomain(event) {
        return this.handleWebsiteDomainRequest(event, async ({ site, body }) => {
            const domain = cleanWebsiteText(body.domain);
            if (!domain) {
                throw new WebsiteCustomDomainError(WEBSITE_CUSTOM_DOMAIN_ERROR_CODES.INVALID_DOMAIN, "domain is required.");
            }

            const domains = await this.getWebsiteCustomDomainService().promoteCustomDomain({ site, domain });
            return this.buildWebsiteDomainsResponse(site, domains);
        });
    }

    async handleWebsiteDomainRequest(event, handle) {
        const requestId = cleanWebsiteText(event?.requestContext?.requestId) || randomUUID();
        try {
            const body = this.parseWebsiteDomainRequestBody(event);
            if (!body) {
                return this.websiteQuoteErrorResponse(400, "invalid_request", "A JSON object request body is required.", requestId);
            }

            const siteId = cleanWebsiteText(event?.queryStringParameters?.siteId || body.siteId);
            if (!siteId) {
                return this.websiteQuoteErrorResponse(400, "invalid_request", "siteId is required.", requestId);
            }

            const accessToken = event.headers?.Authorization || event.headers?.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const site = await this.directBookingWebsiteSiteRepository.getSiteById(siteId);
            if (!site || site.hostId !== hostId) {
                return this.websiteQuoteErrorResponse(404, "site_not_found", "No website was found for this request.", requestId);
            }

            const { statusCode, body: responseBody } = await handle({ site, body, requestId });
            if (event.httpMethod !== "GET") {
                await this.directBookingWebsiteSiteRepository
                    .queueStaticPage(site.id, { evenWhileBusy: true })
                    .catch((error) => console.error(`[StaticPage] queueing site ${site.id} failed:`, error));
            }
            return {
                statusCode,
                headers: draftResponseHeaders,
                body: JSON.stringify(responseBody),
            };
        } catch (error) {
            if (error instanceof WebsiteCustomDomainError) {
                return this.websiteQuoteErrorResponse(error.statusCode, error.code, error.message, requestId);
            }
            if (error?.statusCode === 401 || error?.statusCode === 403) {
                const code = error.statusCode === 401 ? "unauthorized" : "forbidden";
                return this.websiteQuoteErrorResponse(error.statusCode, code, error.message, requestId);
            }
            console.error("Website domain request failed.", error);
            return this.websiteQuoteErrorResponse(500, "internal_error", "We could not complete this domain request. Please try again.", requestId);
        }
    }

    parseWebsiteDomainRequestBody(event) {
        if (!event?.body) {
            return {};
        }

        try {
            const parsedBody = JSON.parse(event.body);
            return parsedBody && typeof parsedBody === "object" && !Array.isArray(parsedBody) ? parsedBody : null;
        } catch {
            return null;
        }
    }

    async refreshWebsiteCustomDomainSafely({ site, customDomain }) {
        try {
            await this.getWebsiteCustomDomainService().syncCustomDomain({ site, domainRecord: customDomain });
        } catch (error) {
            if (!(error instanceof WebsiteCustomDomainError)) {
                throw error;
            }
            console.error("Website custom domain refresh failed; returning the stored status.", error);
        }
    }

    getWebsitePublicHostService() {
        this.websitePublicHostService ??= new WebsitePublicHostService();
        return this.websitePublicHostService;
    }

    getWebsiteSitePropertySnapshots() {
        this.websiteSitePropertySnapshots ??= new WebsiteSitePropertySnapshots({
            propertyService: this.propertyService,
            siteRepository: this.directBookingWebsiteSiteRepository,
            pageSettings: this.getWebsiteElitePageSettings(),
        });
        return this.websiteSitePropertySnapshots;
    }

    getWebsiteElitePageSettings() {
        this.websiteElitePageSettings ??= new WebsiteElitePageSettings(this.directBookingWebsiteRatePlanService);
        return this.websiteElitePageSettings;
    }

    async loadPublicWebsiteHostSafely(site) {
        try {
            return await this.getWebsitePublicHostService().loadPublicHost(site?.hostId);
        } catch (error) {
            console.error(`[WebsitePublicHost] the host block could not be built for site ${site?.id}.`, error);
            return buildEmptyPublicWebsiteHost();
        }
    }

    getWebsiteCustomDomainService() {
        this.websiteCustomDomainService ??= new WebsiteCustomDomainService({
            domainRepository: this.directBookingWebsiteDomainRepository,
            tenantRepository: new CloudFrontTenantRepository(),
            eventRepository: this.directBookingWebsiteEventRepository,
        });
        return this.websiteCustomDomainService;
    }

    async resolveWebsiteQuoteProperty(site, requestedPropertyId) {
        const propertyId = requestedPropertyId?.trim() ?? site.propertyId;
        if (propertyId === site.propertyId) {
            return { propertyId, houseRules: publishedHouseRulesOf(site, propertyId) };
        }
        const servedOthers = await this.readServedOtherPropertiesForQuote({ site, propertyIds: [propertyId] });
        if (servedOthers?.has(propertyId)) {
            return { propertyId, houseRules: publishedHouseRulesOf(site, propertyId, servedOthers) };
        }
        throw servedOthers === null && listsOtherSiteProperty(site.publishedContentOverrides, site.propertyId, propertyId)
            ? websiteSitePropertiesUnreadableError()
            : websiteQuotePropertyNotFoundError();
    }

    websiteQuoteErrorResponse(statusCode, code, message, requestId) {
        return {
            statusCode,
            headers: draftResponseHeaders,
            body: JSON.stringify({ error: { code, message, requestId } }),
        };
    }

    getWebsiteQuoteService() {
        this.websiteQuoteService ??= new WebsiteQuoteService({
            propertyService: this.propertyService,
            quoteTokenSecretProvider: () => this.getWebsiteQuoteTokenSecret(),
        });
        return this.websiteQuoteService;
    }

    async getWebsiteQuoteTokenSecret() {
        if (!this.websiteQuoteTokenSecretPromise) {
            this.websiteQuoteTokenSecretPromise = this.systemManagerRepository
                .getSystemManagerParameter(DIRECT_BOOKING_WEBSITE_QUOTE_TOKEN_SECRET_PARAMETER)
                .catch((error) => {
                    // A transient SSM failure must not poison the warm Lambda.
                    this.websiteQuoteTokenSecretPromise = null;
                    throw error;
                });
        }
        return this.websiteQuoteTokenSecretPromise;
    }

    // -------------------------
    // GET /property/website/preview
    // -------------------------
    async getWebsitePreviewByDraftId(event) {
        try {
            const accessToken = event.headers?.Authorization || event.headers?.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const draftId = String(
                event.queryStringParameters?.draft ||
                event.queryStringParameters?.draftId ||
                ""
            ).trim();

            if (!draftId) {
                return this.badRequest("Missing draftId.");
            }

            const draft = await this.directBookingWebsiteDraftRepository.getDraftById(draftId);
            if (!draft || draft.status === "SUSPENDED" || draft.hostId !== hostId) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website preview not found." }),
                };
            }
            await this.authManager.authorizeOwnerRequest(accessToken, draft.propertyId);

            const [propertyDetails, servedDraft, host] = await Promise.all([
                this.propertyService.getFullPropertyAttributes(draft.propertyId, { includeCalendarAvailability: true }),
                this.getWebsiteElitePageSettings().servePageSettingsOnDraft(draft),
                this.loadPublicWebsiteHostSafely(draft),
            ]);

            await this.recordStandaloneWebsiteEventSafely({
                draftId: draft.id,
                propertyId: draft.propertyId,
                hostId: draft.hostId,
                eventType: "PUBLIC_PREVIEW_OPENED",
                payload: {
                    templateKey: draft.templateKey,
                },
            });

            return {
                statusCode: 200,
                headers: draftResponseHeaders,
                body: JSON.stringify({
                    draft: servedDraft,
                    propertyDetails: toPublicWebsitePropertySnapshotView(propertyDetails),
                    host,
                }),
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            if (error instanceof NotFoundException) {
                return {
                    statusCode: 404,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ message: "Website preview not found." }),
                };
            }
            return this.websiteFailureResponse(error);
        }
    }

    // -------------------------
    // DELETE /property/website/draft
    // -------------------------
    async deleteWebsiteDraft(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = String(eventBody.propertyId || eventBody.property || "").trim();
            const deleteReasons = this.parseWebsiteDeleteReasons(eventBody.deleteReasons);

            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeOwnerRequest(accessToken, propertyId);
            const existingDraft = await this.directBookingWebsiteDraftRepository.getDraftByPropertyIdAndHostId(propertyId, hostId);
            const existingSite = await this.directBookingWebsiteSiteRepository.getSiteByPropertyIdAndHostId(propertyId, hostId);

            if (existingSite?.id) {
                await this.withdrawStaticPageSafely(existingSite);
                await this.releaseWebsiteCustomDomainSafely(existingSite);
                await this.directBookingWebsiteSiteRepository.deleteSiteByPropertyIdAndHostId(propertyId, hostId);
            }

            await this.directBookingWebsiteDraftRepository.deleteDraftByPropertyIdAndHostId(propertyId, hostId);

            await this.recordStandaloneWebsiteEventSafely({
                draftId: existingDraft?.id || null,
                propertyId,
                hostId,
                eventType: "WEBSITE_DELETED",
                payload: {
                    templateKey: existingDraft?.templateKey || "",
                    siteId: existingSite?.id || "",
                    siteStatus: existingSite?.status || "",
                    reasons: deleteReasons,
                },
            });

            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            if (this.isWebsiteDraftClientError(error)) {
                return this.badRequest(error.message);
            }
            if (error instanceof WebsiteDeleteConflictError) {
                return {
                    statusCode: error.statusCode,
                    headers: draftResponseHeaders,
                    body: JSON.stringify({ code: error.code, message: error.message }),
                };
            }
            return this.websiteFailureResponse(error);
        }
    }

    async releaseWebsiteCustomDomainSafely(site) {
        const customDomain = await this.directBookingWebsiteDomainRepository.getCustomDomainBySiteId(site.id);
        if (!customDomain?.verificationDetails?.tenantId) {
            return;
        }
        try {
            await this.getWebsiteCustomDomainService().releaseTenantForSite({ site, record: customDomain });
        } catch (error) {
            console.error(`[CustomDomain] disabling the tenant for ${customDomain.domain} on website delete failed (site ${site.id}).`, error);
        }
    }

    // -------------------------
    // POST /property/draft
    // -------------------------
    async createDraft(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const userId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const propertyId = await this.propertyDraftRepository.createDraft(userId);
            return {
                statusCode: 201,
                headers: responseHeaders,
                body: JSON.stringify({ propertyId }),
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // DELETE /property/draft
    // -------------------------
    async deleteDraft(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const eventBody = JSON.parse(event.body || "{}");
            const propertyId = eventBody.propertyId;
            if (!propertyId) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Missing propertyId." })
                };
            }

            await this.authManager.authorizeDraftOwnerRequest(accessToken, propertyId);
            const existingProperty = await this.propertyService.getBasePropertyInfo(propertyId);
            if (existingProperty) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify({ message: "Property already exists." })
                };
            }

            await this.propertyImageRepository.deleteImagesByPropertyId(propertyId);
            await this.propertyDraftRepository.deleteDraft(propertyId);
            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // GET /property/draft/:id
    // -------------------------
    async getDraft(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const propertyId = event.pathParameters?.id;
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            await this.authManager.authorizeDraftOwnerRequest(accessToken, propertyId);
            const draft = await this.propertyService.getDraft(propertyId);

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(draft),
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    // -------------------------
    // PATCH /property/draft/:id
    // -------------------------
    async updateDraft(event) {
        try {
            const accessToken = event.headers.Authorization || event.headers.authorization;
            const propertyId = event.pathParameters?.id;
            if (!propertyId) {
                return this.badRequest("Missing propertyId.");
            }

            const eventBody = JSON.parse(event.body || "{}");
            await this.authManager.authorizeDraftOwnerRequest(accessToken, propertyId);
            await this.propertyService.updateDraft(propertyId, eventBody);

            return {
                statusCode: 204,
                headers: responseHeaders,
            };
        } catch (error) {
            console.error(error);
            if (this.isDraftContentClientError(error)) {
                return this.badRequest(error.message);
            }
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            }
        }
    }

    isDraftContentClientError(error) {
        return Boolean(error?.message?.startsWith("Draft "));
    }

    async getWebsiteRatePlan(event) {
        try {
            const accessToken = event.headers?.Authorization || event.headers?.authorization;
            const hostId = await this.authManager.authorizeGroupRequest(accessToken, "Host");
            const wantsEntitlementsOnly = event.queryStringParameters?.view === "entitlements";
            const plan = wantsEntitlementsOnly
                ? await this.directBookingWebsiteRatePlanService.getCurrentEntitlements(hostId)
                : await this.directBookingWebsiteRatePlanService.getCurrentPlan(hostId);
            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(plan),
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            };
        }
    }

    async changeWebsiteRatePlan(event) {
        try {
            const accessToken = event.headers?.Authorization || event.headers?.authorization;
            const user = await this.authManager.getAuthorizedUser(accessToken);
            const group = user.UserAttributes?.find((attribute) => attribute.Name === "custom:group")?.Value;
            if (group !== "Host") {
                const error = new Error("You must be a Host.");
                error.statusCode = 403;
                throw error;
            }

            let body;
            try {
                body = JSON.parse(event.body || "{}");
            } catch {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify("Request body must be valid JSON.")
                };
            }

            if (!body || typeof body !== "object" || Array.isArray(body)) {
                return {
                    statusCode: 400,
                    headers: responseHeaders,
                    body: JSON.stringify("Request body must be a JSON object.")
                };
            }

            if (body.action !== undefined) {
                if (body.action !== "billing_portal") {
                    return {
                        statusCode: 400,
                        headers: responseHeaders,
                        body: JSON.stringify("Unsupported website plan action.")
                    };
                }
                const portal = await this.directBookingWebsiteRatePlanService.openBillingPortal(user.Username);
                return {
                    statusCode: 200,
                    headers: responseHeaders,
                    body: JSON.stringify(portal),
                };
            }

            const result = await this.directBookingWebsiteRatePlanService.changePlan({
                accountId: user.Username,
                targetPlan: body.plan,
                customerEmail: user.UserAttributes?.find((attribute) => attribute.Name === "email")?.Value || "",
                withoutPayment: body.withoutPayment,
            });

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify(result),
            };
        } catch (error) {
            console.error(error);
            const isUnauthorizedOutsideLogin = error.statusCode === 401 && !(error instanceof Unauthorized);
            return {
                statusCode: isUnauthorizedOutsideLogin ? 500 : error.statusCode || 500,
                headers: responseHeaders,
                body: JSON.stringify(error.message || "Something went wrong, please contact support.")
            };
        }
    }

    async handleWebsiteRatePlanWebhook(event) {
        try {
            const headers = event.headers || {};
            const signature = headers["Stripe-Signature"] || headers["stripe-signature"] || "";
            const rawBody = event.isBase64Encoded
                ? Buffer.from(event.body || "", "base64").toString("utf8")
                : String(event.body || "");

            await this.directBookingWebsiteRatePlanService.handleStripeWebhook(rawBody, signature);

            return {
                statusCode: 200,
                headers: responseHeaders,
                body: JSON.stringify({ received: true }),
            };
        } catch (error) {
            console.error(error);
            return {
                statusCode: error.statusCode || 400,
                headers: responseHeaders,
                body: JSON.stringify({ message: error.message || "Unable to process Stripe webhook." }),
            };
        }
    }


    // -------------------------
    // Helper method (internal only)
    // -------------------------
    async createPropertyObject(propertyBuilder, body, userId, { skipImages = false } = {}) {
        let builder =
            await propertyBuilder.addBasePropertyInfo(body.property, body.propertyType.property_type, userId);

        builder = builder
            .addAvailability(body.propertyAvailability)
            .addCheckIn(body.propertyCheckIn)
            .addLocation(body.propertyLocation)
            .addPricing(body.propertyPricing)
            .addPropertyType(body.propertyType)
            .addPropertyTestStatus(body.propertyTestStatus);
        if (!skipImages) {
            builder = builder.addImages(body.propertyImages);
        }

        builder = await builder.addAmenities(body.propertyAmenities);
        builder = await builder.addGeneralDetails(body.propertyGeneralDetails);
        builder = await builder.addRules(body.propertyRules);
        builder = await builder.addAvailabilityRestrictions({restriction: "MaximumNightsPerYear", value: 30});

        if (builder.propertyType.property_type === "Boat" || builder.propertyType.property_type === "Camper") {
            builder = await builder.addTechnicalDetails(body.propertyTechnicalDetails)
        }

        return builder.build();
    }

}
