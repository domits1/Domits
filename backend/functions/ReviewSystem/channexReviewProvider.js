import { setTimeout as delay } from "node:timers/promises";
import IntegrationAccountRepository from "./.shared/integrations/repositories/integrationAccountRepository.js";
import IntegrationPropertyRepository from "./.shared/integrations/repositories/integrationPropertyRepository.js";
import ListingDistributionRepository from "./.shared/channelManagement/repositories/listingDistributionRepository.js";
import ChannexCredentialStore from "./.shared/channelManagement/providers/channex/credentialStore.js";
import ChannexProviderClient from "./.shared/channelManagement/providers/channex/providerClient.js";
import { findLiveChannexMapping } from "./.shared/channelManagement/services/liveChannexMapping.js";
import { refuseUnlessHostListing } from "./.shared/channelManagement/utils/hostListingAccess.js";
import { ReviewProviderError } from "./business/model/reviewProvider.js";

const sources = new Map([
  ["airbnb", "airbnb"],
  ["bookingcom", "booking.com"],
  ["expedia", "expedia"],
]);
const statusCodes = new Map([
  [401, "unauthorized"],
  [403, "forbidden"],
  [404, "not_found"],
  [422, "unprocessable"],
  [429, "rate_limited"],
]);
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isText = (value) => typeof value === "string" && value.trim().length > 0;
const invalidResponse = () => new ReviewProviderError("invalid_response");

const optional = (value, valid) => {
  if (value == null) return null;
  if (!valid(value)) throw invalidResponse();
  return value;
};
const string = (value) => optional(value, (item) => typeof item === "string");

function mapReview(row, propertyId) {
  const attributes = row?.attributes;
  if (row?.type !== "review" || !isText(row.id) || !isRecord(attributes) ||
      (attributes.id != null && attributes.id !== row.id)) {
    throw invalidResponse();
  }

  const relatedId = (name) => optional(row.relationships?.[name]?.data?.id, isText);
  const externalPropertyId = relatedId("property");
  if (!externalPropertyId) throw invalidResponse();
  if (externalPropertyId !== propertyId) throw new ReviewProviderError("scope_mismatch");

  const ota = string(attributes.ota);
  const scores = optional(attributes.scores, Array.isArray) ?? [];
  const tags = optional(attributes.tags, (items) =>
    Array.isArray(items) && items.every((tag) => typeof tag === "string")) ?? [];

  return {
    externalReviewId: row.id,
    externalPropertyId,
    externalReservationId: string(attributes.ota_reservation_id),
    externalBookingId: relatedId("booking"),
    externalChannelId: relatedId("channel"),
    source: sources.get(ota?.toLowerCase().replaceAll(".", "")) ?? "unknown",
    guestName: string(attributes.guest_name),
    content: string(attributes.content),
    overallScore: optional(attributes.overall_score, Number.isFinite),
    scores: scores.map((entry) => {
      if (!isText(entry?.category) || !Number.isFinite(entry.score)) throw invalidResponse();
      return { category: entry.category, score: entry.score };
    }),
    receivedAt: string(attributes.received_at),
    insertedAt: string(attributes.inserted_at),
    updatedAt: string(attributes.updated_at),
    reply: string(attributes.reply),
    isReplied: optional(attributes.is_replied, (value) => typeof value === "boolean"),
    tags,
    providerMetadata: {
      ota,
      isHidden: optional(attributes.is_hidden, (value) => typeof value === "boolean"),
      listingId: string(attributes.listing_id),
    },
  };
}

function requestError({ failure, status, retryAfterMs }) {
  const providerError = status >= 500 && status <= 599;
  const code = failure ?? statusCodes.get(status) ?? (providerError ? "provider_error" : "request_failed");
  return new ReviewProviderError(code, {
    status,
    retryAfterMs,
    retryable: providerError || status === 429 || failure === "network" || failure === "timeout",
  });
}

/** @implements {import("./business/model/reviewProvider.js").ReviewProvider} */
export default class ChannexReviewProvider {
  #userId;
  #domitsPropertyId;

  constructor({ userId, domitsPropertyId }, {
    listings = new ListingDistributionRepository(),
    accounts = new IntegrationAccountRepository(),
    props = new IntegrationPropertyRepository(),
    credentialStore = new ChannexCredentialStore(),
    client = new ChannexProviderClient(),
    wait = delay,
  } = {}) {
    this.#userId = userId;
    this.#domitsPropertyId = domitsPropertyId;
    Object.assign(this, { listings, accounts, props, credentialStore, client, wait });
  }

  async #resolveScope() {
    const userId = this.#userId;
    if (!isText(userId)) throw new ReviewProviderError("unauthorized");
    if (!isText(this.#domitsPropertyId)) throw new ReviewProviderError("invalid_request");

    const listing = await this.listings.findListing(this.#domitsPropertyId);
    if (refuseUnlessHostListing(listing, userId)) throw new ReviewProviderError("not_found");

    const mapping = await findLiveChannexMapping(this, userId, listing.propertyId);
    if (!mapping) throw new ReviewProviderError("configuration");

    const credentials = await this.credentialStore.readSecretOrNull(mapping.account.credentialsRef)
      .catch(() => { throw new ReviewProviderError("credential_store", { retryable: true }); });
    if (!credentials?.apiKey) throw new ReviewProviderError("configuration");

    return { credentials, propertyId: mapping.externalPropertyId };
  }

  async #read(request) {
    const scope = await this.#resolveScope();
    // Bound a synchronous read to two attempts. Surface long provider cooldowns to the caller.
    for (let attempt = 1; ; attempt += 1) {
      const result = await request(scope);
      if (!result.failure && !result.status) return { body: result.body, propertyId: scope.propertyId };
      const error = requestError(result);
      if (!error.retryable || attempt === 2 || error.retryAfterMs > 1000) throw error;
      await this.wait(Math.max(error.retryAfterMs ?? 0, 200 + Math.floor(Math.random() * 100)));
    }
  }

  async getReviews({ page = 1, limit = 10, direction = "desc" } = {}) {
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) ||
        limit < 1 || limit > 100 || !["asc", "desc"].includes(direction)) {
      throw new ReviewProviderError("invalid_request");
    }

    const { body, propertyId } = await this.#read(({ credentials, propertyId }) =>
      this.client.listReviews(credentials, { propertyId, page, limit, direction }));
    const meta = body?.meta;
    if (!Array.isArray(body?.data) || !Number.isSafeInteger(meta?.total) ||
        meta.total < 0 || meta.page !== page || meta.limit !== limit ||
        body.data.length > limit || body.data.length > meta.total) {
      throw invalidResponse();
    }
    return { reviews: body.data.map((row) => mapReview(row, propertyId)), page, limit, total: meta.total };
  }

  async getReview(reviewId) {
    if (!isText(reviewId) || !/^[a-zA-Z0-9_-]+$/.test(reviewId)) {
      throw new ReviewProviderError("invalid_request");
    }

    const { body, propertyId } = await this.#read(({ credentials }) =>
      this.client.getReview(credentials, reviewId));
    if (body?.data?.id !== reviewId) throw invalidResponse();
    return mapReview(body.data, propertyId);
  }
}
