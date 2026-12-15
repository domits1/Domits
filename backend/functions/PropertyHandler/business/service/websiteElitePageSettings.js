import { DirectBookingWebsiteRatePlanService } from "./directBookingWebsiteRatePlanService.js";
import { SITE_PROPERTIES_OVERRIDE_KEY } from "./websiteSiteProperties.js";
import { withinTimeLimit } from "../../util/timeLimit.js";

export const SITE_PAGES_OVERRIDE_KEY = "sitePages";
export const SITE_PAGES_ENTITLEMENT = "website.unlimited_pages";
export const SITE_PROPERTIES_ENTITLEMENT = "website.multi_property";
export const WEBSITE_PLAN_READ_TIMEOUT_MS = 3000;
export const WEBSITE_PLAN_CACHE_MS = 60_000;

const ELITE_OVERRIDE_ENTITLEMENTS = Object.freeze([
  [SITE_PAGES_OVERRIDE_KEY, SITE_PAGES_ENTITLEMENT],
  [SITE_PROPERTIES_OVERRIDE_KEY, SITE_PROPERTIES_ENTITLEMENT],
]);

const hasKey = (overrides, key) => Boolean(overrides) && Object.hasOwn(overrides, key);

const listEliteKeys = (...overridesList) =>
  ELITE_OVERRIDE_ENTITLEMENTS.filter(([key]) => overridesList.some((overrides) => hasKey(overrides, key)));

const listBlockedKeys = (eliteKeys, entitlements) =>
  eliteKeys.filter(([, entitlement]) => !entitlements.includes(entitlement)).map(([key]) => key);

const allowsEliteSiteFeatures = (entitlements) =>
  ELITE_OVERRIDE_ENTITLEMENTS.every(([, entitlement]) => entitlements.includes(entitlement));

const withoutKeys = (overrides, keys) =>
  keys.some((key) => hasKey(overrides, key))
    ? Object.fromEntries(Object.entries(overrides).filter(([key]) => !keys.includes(key)))
    : overrides;

export class WebsiteElitePageSettings {
  constructor(
    ratePlanService = new DirectBookingWebsiteRatePlanService(),
    { planReadTimeoutMs = WEBSITE_PLAN_READ_TIMEOUT_MS } = {}
  ) {
    this.ratePlanService = ratePlanService;
    this.planReadTimeoutMs = planReadTimeoutMs;
    this.sharedPlanReads = new Map();
  }

  async servePublicSiteSettings({ hostId, overrides }) {
    const entitlements = await this.readEntitlements(hostId, () => this.readSharedPlan(hostId));
    return {
      overrides: withoutKeys(overrides, listBlockedKeys(listEliteKeys(overrides), entitlements)),
      allowsEliteSiteFeatures: allowsEliteSiteFeatures(entitlements),
    };
  }

  async servePageSettingsOnDraft(draft) {
    const eliteKeys = listEliteKeys(draft?.contentOverrides, draft?.publishedContentOverrides);
    if (eliteKeys.length === 0) return draft;

    const blockedKeys = listBlockedKeys(eliteKeys, await this.readEntitlements(draft.hostId));
    if (blockedKeys.length === 0) return draft;

    return {
      ...draft,
      contentOverrides: withoutKeys(draft.contentOverrides, blockedKeys),
      publishedContentOverrides: withoutKeys(draft.publishedContentOverrides, blockedKeys),
    };
  }

  async allowsSiteProperties(hostId) {
    return (await this.readEntitlements(hostId)).includes(SITE_PROPERTIES_ENTITLEMENT);
  }

  async readSitePropertiesAllowed(hostId) {
    return (await this.readEntitlementsInTime(hostId)).includes(SITE_PROPERTIES_ENTITLEMENT);
  }

  readSharedPlan(hostId) {
    const now = Date.now();
    const shared = this.sharedPlanReads.get(hostId);
    if (shared && shared.expiresAt > now) {
      return shared.read;
    }

    this.sharedPlanReads.forEach(({ expiresAt }, sharedHostId) => {
      if (expiresAt <= now) this.sharedPlanReads.delete(sharedHostId);
    });
    const entry = {
      read: this.ratePlanService.getCurrentEntitlements(hostId),
      expiresAt: now + WEBSITE_PLAN_CACHE_MS,
    };
    this.sharedPlanReads.set(hostId, entry);
    entry.read.then(
      () => {
        entry.expiresAt = Date.now() + WEBSITE_PLAN_CACHE_MS;
      },
      () => {
        if (this.sharedPlanReads.get(hostId) === entry) this.sharedPlanReads.delete(hostId);
      }
    );
    return entry.read;
  }

  async readEntitlementsInTime(hostId, readPlan = () => this.ratePlanService.getCurrentEntitlements(hostId)) {
    const { entitlements } = await withinTimeLimit(
      readPlan(),
      this.planReadTimeoutMs,
      () => new Error("The website plan read did not answer in time.")
    );
    return entitlements;
  }

  async readEntitlements(hostId, readPlan) {
    try {
      return await this.readEntitlementsInTime(hostId, readPlan);
    } catch (error) {
      console.error(
        `[WebsitePageSettings] the website plan of host ${hostId} could not be read, so Elite page settings are not served.`,
        error
      );
      return [];
    }
  }
}
