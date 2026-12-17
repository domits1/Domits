import { PROPERTY_API_BASE } from "../../hostproperty/constants";
import { getApiErrorMessage } from "../../hostproperty/utils/hostPropertyUtils";

const MISSING_PUBLISHED_WEBSITE_STATUSES = new Set([404, 410]);
const PUBLIC_WEBSITE_REQUEST_ERROR_NAME = "PublicWebsiteRequestError";
const SITE_PROPERTY_UNAVAILABLE_ERROR_NAME = "SitePropertyUnavailableError";
export const SITE_PROPERTY_UNAVAILABLE_MESSAGE = "This property is not available.";
const SITE_PROPERTY_LOAD_ERROR_MESSAGE = "We could not load this property.";

export class PublicWebsiteRequestError extends Error {
  constructor(message, status) {
    super(message);
    this.name = PUBLIC_WEBSITE_REQUEST_ERROR_NAME;
    this.status = Number(status) || 0;
  }
}

export class SitePropertyUnavailableError extends Error {
  constructor() {
    super(SITE_PROPERTY_UNAVAILABLE_MESSAGE);
    this.name = SITE_PROPERTY_UNAVAILABLE_ERROR_NAME;
  }
}

export const isSitePropertyUnavailableError = (error) => error?.name === SITE_PROPERTY_UNAVAILABLE_ERROR_NAME;

export const isMissingPublishedWebsiteError = (error) =>
  error?.name === PUBLIC_WEBSITE_REQUEST_ERROR_NAME &&
  MISSING_PUBLISHED_WEBSITE_STATUSES.has(Number(error.status));

const buildPublicWebsiteResolveUrl = (domain) =>
  `${PROPERTY_API_BASE}/website/public/resolve?domain=${encodeURIComponent(domain)}`;
const SITE_PROPERTY_CARDS_VIEW = "cards";

const buildPublicWebsiteRenderUrl = ({ siteId, domain, siteProperties = "", siteProperty = "" }) => {
  const searchParameters = new URLSearchParams();
  if (siteId) {
    searchParameters.set("site", siteId);
  }
  if (domain) {
    searchParameters.set("domain", domain);
  }
  if (siteProperties) {
    searchParameters.set("siteProperties", siteProperties);
  }
  if (siteProperty) {
    searchParameters.set("siteProperty", siteProperty);
  }

  return `${PROPERTY_API_BASE}/website/public/render?${searchParameters.toString()}`;
};

const normalizePublicWebsiteResolution = (payload) => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  return {
    siteId: String(payload.siteId || "").trim(),
    propertyId: String(payload.propertyId || "").trim(),
    templateKey: String(payload.templateKey || "").trim(),
    primaryLocale: String(payload.primaryLocale || "").trim(),
    siteName: String(payload.siteName || "").trim(),
    siteStatus: String(payload.siteStatus || "").trim(),
    publishedAt: Number(payload.publishedAt || 0) || null,
    isReachable: Boolean(payload.isReachable),
    domain: payload.domain && typeof payload.domain === "object" ? payload.domain : null,
  };
};

const normalizePublicWebsiteRenderPayload = (payload) => {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  return {
    resolution: normalizePublicWebsiteResolution(payload.resolution),
    site: payload.site && typeof payload.site === "object" ? payload.site : null,
    domain: payload.domain && typeof payload.domain === "object" ? payload.domain : null,
    propertySnapshot: payload.propertySnapshot && typeof payload.propertySnapshot === "object" ? payload.propertySnapshot : null,
    host: payload.host && typeof payload.host === "object" ? payload.host : null,
    contentOverrides: payload.contentOverrides && typeof payload.contentOverrides === "object" ? payload.contentOverrides : {},
    themeOverrides: payload.themeOverrides && typeof payload.themeOverrides === "object" ? payload.themeOverrides : {},
    renderSource: String(payload.renderSource || "").trim(),
    ...(Array.isArray(payload.siteProperties) ? { siteProperties: payload.siteProperties } : {}),
    ...(payload.allowsEliteSiteFeatures === true ? { allowsEliteSiteFeatures: true } : {}),
    ...(typeof payload.mainPropertySlug === "string" ? { mainPropertySlug: payload.mainPropertySlug } : {}),
  };
};

export const fetchPublicWebsiteSiteResolution = async (domain) => {
  const normalizedDomain = String(domain || "").trim().toLowerCase();
  if (!normalizedDomain) {
    throw new Error("Missing website domain.");
  }

  const response = await fetch(buildPublicWebsiteResolveUrl(normalizedDomain), {
    method: "GET",
    cache: "no-store",
  });

  if (!response.ok) {
    const errorMessage = await getApiErrorMessage(response, "We could not resolve this published website.");
    throw new PublicWebsiteRequestError(errorMessage, response.status);
  }

  return normalizePublicWebsiteResolution(await response.json());
};

export const fetchPublicWebsiteRenderModel = async ({ siteId = "", domain = "" }) => {
  const normalizedSiteId = String(siteId || "").trim();
  const normalizedDomain = String(domain || "").trim().toLowerCase();
  if (!normalizedSiteId && !normalizedDomain) {
    throw new Error("Missing website siteId or domain.");
  }

  const response = await fetch(
    buildPublicWebsiteRenderUrl({
      siteId: normalizedSiteId,
      domain: normalizedDomain,
      siteProperties: SITE_PROPERTY_CARDS_VIEW,
    }),
    {
      method: "GET",
      cache: "no-store",
    }
  );

  if (!response.ok) {
    const errorMessage = await getApiErrorMessage(response, "We could not load this published website.");
    throw new PublicWebsiteRequestError(errorMessage, response.status);
  }

  return normalizePublicWebsiteRenderPayload(await response.json());
};

const readJsonBody = async (response) => {
  try {
    return await response.json();
  } catch {
    return null;
  }
};

const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const fetchPublicWebsiteSitePropertySnapshot = async ({ siteId = "", domain = "", slug }) => {
  const response = await fetch(
    buildPublicWebsiteRenderUrl({
      siteId: String(siteId || "").trim(),
      domain: String(domain || "").trim().toLowerCase(),
      siteProperty: slug,
    }),
    { method: "GET", cache: "no-store" }
  );
  if (response.status === 404) {
    throw new SitePropertyUnavailableError();
  }

  const siteProperty = response.ok ? (await readJsonBody(response))?.siteProperty : null;
  if (siteProperty?.slug !== slug || !isPlainObject(siteProperty?.propertySnapshot?.property)) {
    throw new PublicWebsiteRequestError(SITE_PROPERTY_LOAD_ERROR_MESSAGE, response.status);
  }
  return siteProperty.propertySnapshot;
};
