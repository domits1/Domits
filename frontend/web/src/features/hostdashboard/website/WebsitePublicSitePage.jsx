import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { useLocation, useParams } from "react-router-dom";
import { recordPublicWebsiteAnalyticsEventSafely } from "./analytics/websiteAnalyticsService";
import {
  WEBSITE_ANALYTICS_SURFACE_LIVE,
  WEBSITE_SITE_LCP_RECORDED_EVENT,
} from "./analytics/websiteAnalyticsEventTypes";
import {
  getWebsiteAnalyticsViewport,
  startWebsitePreviewLcpObserver,
} from "./analytics/websitePreviewAnalytics";
import { buildWebsiteTemplateModel } from "./rendering/buildWebsiteTemplateModel";
import { getWebsiteTemplateRenderer } from "./rendering/templateRegistry";
import {
  resolveWebsitePreviewSkeletonViewport,
  WebsitePreviewSkeleton,
} from "./rendering/WebsitePreviewSkeleton";
import { WebsiteTemplateSurface } from "./rendering/WebsiteTemplatePreview";
import { applyWebsiteDraftContentOverrides } from "./rendering/websiteDraftContentOverrides";
import { applyWebsiteDraftThemeOverrides, resolveWebsiteBackgroundColor } from "./rendering/websiteDraftThemeOverrides";
import {
  MAIN_SITE_PAGE_KEY,
  buildSiteHref,
  resolveSitePageFromPath,
  resolveSitePageTitle,
} from "./rendering/websitePages";
import {
  buildSitePropertyModel,
  buildSitePropertyRequestHref,
  limitSitePropertyStayGuests,
  listRoutableSiteProperties,
  normalizeServedSiteProperties,
  readSitePropertyStayQuery,
  resolveSitePropertyPageTitle,
  resolveSitePropertyRoute,
} from "./rendering/websiteSiteProperties";
import { SITE_PROPERTY_PAGES, buildSiteBookingHref } from "./rendering/WebsiteSitePropertyPage";
import { resolveGuestCapacity } from "./rendering/booking/quoteModel";
import EliteSitePropertiesHome from "./rendering/templates/elite/EliteSitePropertiesHome";
import SitePropertyLoadState from "./rendering/SitePropertyLoadState";
import { useSitePropertySnapshot } from "./rendering/useSitePropertySnapshot";
import PageNotFound from "../../../utils/error/404NotFound";
import { enrichWebsitePropertyDetails } from "./services/websitePropertyService";
import {
  fetchPublicWebsiteRenderModel,
  isMissingPublishedWebsiteError,
} from "./services/websitePublicSiteService";
import { buildWebsiteHeadTags } from "./seo/websiteHeadTags";
import { useWebsiteHeadTags } from "./seo/useWebsiteHeadTags";
import { resolveDirectBookingWebsiteSurface } from "./directBookingWebsiteSurface";
import {
  subscribeToWebsiteLiveSiteUpdates,
  WEBSITE_LIVE_SITE_UPDATE_MESSAGE_TYPE,
} from "./services/websitePreviewSync";
import styles from "./WebsitePublicPreviewPage.module.scss";

const LIVE_SITE_REFRESH_RETRY_INTERVAL_MS = 2000;
const LIVE_SITE_REFRESH_WINDOW_MS = 8000;

export const normalizeWebsiteDomain = (value) => {
  const normalizedValue = String(value || "").trim().toLowerCase();
  if (!normalizedValue) {
    return "";
  }

  const withoutProtocol = normalizedValue.replace(/^https?:\/\//, "");
  const hostSegment = withoutProtocol.split("/")[0] || "";
  return hostSegment.split(":")[0] || "";
};

const formatWebsiteTitleFromDomain = (domain) => {
  const normalizedDomain = normalizeWebsiteDomain(domain);
  const domainLabel = normalizedDomain.split(".")[0] || "";
  if (!domainLabel) {
    return "";
  }

  const cleanedLabel = domainLabel.replace(/-[a-f0-9]{8,12}$/i, "");
  return cleanedLabel
    .split("-")
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join(" ");
};

const resolveFallbackPropertyId = ({ resolution, renderPayload }) => {
  const candidateValues = [
    resolution?.propertyId,
    renderPayload?.resolution?.propertyId,
    renderPayload?.propertySnapshot?.property?.id,
    renderPayload?.propertySnapshot?.property?.ID,
    renderPayload?.propertySnapshot?.id,
    renderPayload?.propertySnapshot?.ID,
  ];

  const normalizedPropertyId = candidateValues
    .map((value) => String(value || "").trim())
    .find(Boolean);

  return normalizedPropertyId || "";
};

const resolveUnavailableWebsiteTitle = ({ renderPayload, resolution, requestedDomain }) => {
  const candidateTitles = [
    renderPayload?.site?.siteName,
    resolution?.siteName,
    renderPayload?.propertySnapshot?.site?.title,
    renderPayload?.propertySnapshot?.property?.title,
    renderPayload?.propertySnapshot?.property?.name,
  ];

  const resolvedTitle = candidateTitles.map((value) => String(value || "").trim()).find(Boolean);
  if (resolvedTitle) {
    return resolvedTitle;
  }

  return formatWebsiteTitleFromDomain(requestedDomain) || "Published website unavailable";
};

function WebsitePublicSitePage({ onSitePagesLoaded = null, requiresActivePage = false }) {
  const { domain: routeDomain = "", "*": routeSitePath = "" } = useParams();
  const { search: locationSearch } = useLocation();
  const [resolution, setResolution] = useState(null);
  const [renderPayload, setRenderPayload] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [isMissingPublishedWebsite, setIsMissingPublishedWebsite] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshRetryIntervalRef = useRef(null);
  const settledRequestKeyRef = useRef("");
  const refreshRetryTimeoutRef = useRef(null);
  const hasPendingRefreshHintRef = useRef(false);

  const requestedDomain = useMemo(() => {
    const routeRequestedDomain = normalizeWebsiteDomain(routeDomain);
    if (routeRequestedDomain) {
      return routeRequestedDomain;
    }

    return normalizeWebsiteDomain(globalThis.location?.host || "");
  }, [routeDomain]);
  const requestedSiteId = String(new URLSearchParams(globalThis.location?.search || "").get("siteId") || "").trim();
  const requestKey = JSON.stringify([requestedDomain, requestedSiteId]);

  useEffect(() => {
    let isMounted = true;

    const loadPublishedWebsite = async () => {
      setIsLoading(true);
      setLoadError("");
      setIsMissingPublishedWebsite(false);

      try {
        const nextRenderPayload = await fetchPublicWebsiteRenderModel({
          siteId: requestedSiteId,
          domain: requestedDomain,
        });
        const nextResolution = nextRenderPayload?.resolution || null;

        if (!isMounted) {
          return;
        }

        settledRequestKeyRef.current = JSON.stringify([requestedDomain, requestedSiteId]);
        setResolution(nextResolution);
        setRenderPayload(nextRenderPayload);
        setIsLoading(false);

        if (!nextRenderPayload?.propertySnapshot) {
          return;
        }

        const nextPropertySnapshot = await enrichWebsitePropertyDetails(nextRenderPayload.propertySnapshot, null, {
          host: nextRenderPayload.host,
          publicVisitor: true,
        });
        if (!isMounted || nextPropertySnapshot === nextRenderPayload.propertySnapshot) {
          return;
        }

        setRenderPayload((currentPayload) =>
          currentPayload
            ? {
                ...currentPayload,
                propertySnapshot: nextPropertySnapshot,
              }
            : currentPayload
        );
      } catch (error) {
        if (!isMounted) {
          return;
        }

        settledRequestKeyRef.current = JSON.stringify([requestedDomain, requestedSiteId]);
        setResolution(null);
        setRenderPayload(null);
        setLoadError(error?.message || "We could not load this published website.");
        setIsMissingPublishedWebsite(isMissingPublishedWebsiteError(error));
        setIsLoading(false);
      }
    };

    loadPublishedWebsite();

    return () => {
      isMounted = false;
    };
  }, [requestedDomain, requestedSiteId, refreshVersion]);

  const publicModel = useMemo(() => {
    if (!renderPayload?.propertySnapshot) {
      return null;
    }

    const baseModel = buildWebsiteTemplateModel({
      propertyDetails: renderPayload.propertySnapshot,
      summaryProperty: null,
      locale: renderPayload.site?.primaryLocale || resolution?.primaryLocale,
    });
    const themedModel = applyWebsiteDraftThemeOverrides(baseModel, renderPayload.themeOverrides || {});

    return applyWebsiteDraftContentOverrides(
      themedModel,
      renderPayload.contentOverrides || {},
      renderPayload?.site?.templateKey || resolution?.templateKey || ""
    );
  }, [renderPayload, resolution?.primaryLocale, resolution?.templateKey]);
  const servedSiteProperties = useMemo(
    () => normalizeServedSiteProperties(renderPayload?.siteProperties),
    [renderPayload?.siteProperties]
  );
  const routableSiteProperties = useMemo(() => listRoutableSiteProperties(renderPayload), [renderPayload]);

  const templateId = renderPayload?.site?.templateKey || resolution?.templateKey || "";
  const isCurrentRequestSettled = settledRequestKeyRef.current === requestKey;
  const activePageKey = resolveSitePageFromPath(routeSitePath, isCurrentRequestSettled ? publicModel?.sitePages : null);
  const sitePropertyRoute = resolveSitePropertyRoute(
    routeSitePath,
    isCurrentRequestSettled ? routableSiteProperties : []
  );
  const activeSiteProperty = sitePropertyRoute?.property || null;
  const sitePropertySnapshot = useSitePropertySnapshot({
    property: activeSiteProperty,
    siteId: requestedSiteId,
    domain: requestedDomain,
    revision: renderPayload?.resolution?.publishedAt ?? null,
  });
  const shownSiteProperty = sitePropertySnapshot.property;
  const sitePropertyModel = useMemo(
    () =>
      shownSiteProperty && publicModel
        ? buildSitePropertyModel({
            siteModel: publicModel,
            property: shownSiteProperty,
            contentOverrides: renderPayload?.contentOverrides,
            themeOverrides: renderPayload?.themeOverrides,
            templateKey: templateId,
          })
        : null,
    [shownSiteProperty, publicModel, renderPayload?.contentOverrides, renderPayload?.themeOverrides, templateId]
  );
  const isActivePageFound = sitePropertyRoute ? sitePropertyRoute.isFound : activePageKey !== MAIN_SITE_PAGE_KEY;
  const isMissingSiteProperty = sitePropertyRoute?.isFound === false;
  const isMissingRequiredPage =
    isMissingSiteProperty || (requiresActivePage && (!isCurrentRequestSettled || (!isLoading && !isActivePageFound)));
  const pageModel = sitePropertyModel || publicModel;
  const activePageTitle = sitePropertyModel
    ? resolveSitePropertyPageTitle(sitePropertyModel)
    : resolveSitePageTitle(publicModel?.sitePages, activePageKey);
  const pageBasePath = routeDomain ? `/website-live/${encodeURIComponent(requestedDomain)}` : "";
  const pageSearch = requestedSiteId ? `?siteId=${encodeURIComponent(requestedSiteId)}` : "";
  const TemplateComponent = getWebsiteTemplateRenderer(templateId);
  const canRenderPublishedSite = !loadError && publicModel && TemplateComponent;
  const isPanoramaTemplate = templateId === "panorama-landing";
  const skeletonViewport = resolveWebsitePreviewSkeletonViewport();

  const resolvedSiteId = String(renderPayload?.site?.id || resolution?.siteId || requestedSiteId || "").trim();
  const resolvedDomain = normalizeWebsiteDomain(
    renderPayload?.domain?.domain || resolution?.domain?.domain || requestedDomain
  );
  const fallbackPropertyId = useMemo(
    () => resolveFallbackPropertyId({ resolution, renderPayload }),
    [renderPayload, resolution]
  );
  const recoveryHref = fallbackPropertyId
    ? `/listingdetails?ID=${encodeURIComponent(fallbackPropertyId)}`
    : "/home";
  const recoveryLabel = fallbackPropertyId ? "View listing on Domits" : "Browse stays on Domits";
  const unavailableWebsiteTitle = resolveUnavailableWebsiteTitle({
    renderPayload,
    resolution,
    requestedDomain: resolvedDomain || requestedDomain,
  });

  const isDirectBookingWebsiteHost = resolveDirectBookingWebsiteSurface({
    hostname: globalThis.location?.hostname || "",
    pathname: globalThis.location?.pathname || "",
  }).isHost;
  const requestedSiteKey = requestedSiteId || requestedDomain;
  const isRequestedSiteLoaded = useMemo(() => {
    const loadedSiteId = String(renderPayload?.site?.id || "").trim();
    if (requestedSiteId) {
      return !loadedSiteId || loadedSiteId === requestedSiteId;
    }

    const loadedDomain = normalizeWebsiteDomain(renderPayload?.domain?.domain || "");
    return !loadedDomain || loadedDomain === requestedDomain;
  }, [renderPayload, requestedDomain, requestedSiteId]);
  const headTagsModel = isRequestedSiteLoaded ? pageModel : null;
  const websiteHeadTags = useMemo(() => {
    if (!isDirectBookingWebsiteHost) {
      return buildWebsiteHeadTags({ model: headTagsModel, isDirectBookingHost: false, pageTitle: activePageTitle });
    }

    if (!isRequestedSiteLoaded) {
      return null;
    }

    if (canRenderPublishedSite) {
      return buildWebsiteHeadTags({
        model: pageModel,
        fallbackTitle: unavailableWebsiteTitle,
        pageTitle: activePageTitle,
      });
    }

    if (isLoading) {
      return null;
    }

    return buildWebsiteHeadTags({
      fallbackTitle: unavailableWebsiteTitle,
      isUnavailable: true,
      isMissing: isMissingPublishedWebsite,
    });
  }, [
    activePageTitle,
    canRenderPublishedSite,
    headTagsModel,
    isDirectBookingWebsiteHost,
    isLoading,
    isMissingPublishedWebsite,
    isRequestedSiteLoaded,
    pageModel,
    unavailableWebsiteTitle,
  ]);

  useWebsiteHeadTags({
    key: isMissingRequiredPage ? "" : requestedSiteKey,
    tags: isMissingRequiredPage ? null : websiteHeadTags,
  });

  useEffect(() => {
    if (onSitePagesLoaded && !isLoading && isCurrentRequestSettled) {
      onSitePagesLoaded(publicModel?.sitePages, routableSiteProperties);
    }
  }, [isCurrentRequestSettled, isLoading, onSitePagesLoaded, publicModel, routableSiteProperties]);

  const clearRefreshRetryWindow = useCallback(() => {
    if (refreshRetryIntervalRef.current) {
      globalThis.clearInterval(refreshRetryIntervalRef.current);
      refreshRetryIntervalRef.current = null;
    }

    if (refreshRetryTimeoutRef.current) {
      globalThis.clearTimeout(refreshRetryTimeoutRef.current);
      refreshRetryTimeoutRef.current = null;
    }
  }, []);

  const triggerPublishedSiteRefresh = useCallback(() => {
    setRefreshVersion((currentVersion) => currentVersion + 1);
  }, []);

  const startRefreshRetryWindow = useCallback(() => {
    clearRefreshRetryWindow();

    if (globalThis.document?.visibilityState === "hidden") {
      hasPendingRefreshHintRef.current = true;
      return;
    }

    hasPendingRefreshHintRef.current = false;
    triggerPublishedSiteRefresh();

    refreshRetryIntervalRef.current = globalThis.setInterval(() => {
      triggerPublishedSiteRefresh();
    }, LIVE_SITE_REFRESH_RETRY_INTERVAL_MS);

    refreshRetryTimeoutRef.current = globalThis.setTimeout(() => {
      clearRefreshRetryWindow();
    }, LIVE_SITE_REFRESH_WINDOW_MS);
  }, [clearRefreshRetryWindow, triggerPublishedSiteRefresh]);

  useEffect(() => {
    const unsubscribeStorage = subscribeToWebsiteLiveSiteUpdates(
      {
        siteId: resolvedSiteId,
        domain: resolvedDomain,
      },
      () => {
        startRefreshRetryWindow();
      }
    );

    const handleMessage = (event) => {
      const payload = event?.data;
      if (!payload || payload.type !== WEBSITE_LIVE_SITE_UPDATE_MESSAGE_TYPE) {
        return;
      }

      const payloadSiteId = String(payload.siteId || "").trim();
      const payloadDomain = normalizeWebsiteDomain(payload.domain);
      const matchesSiteId = resolvedSiteId && payloadSiteId === resolvedSiteId;
      const matchesDomain = resolvedDomain && payloadDomain === resolvedDomain;
      if (!matchesSiteId && !matchesDomain) {
        return;
      }

      startRefreshRetryWindow();
    };

    const handleVisibilityChange = () => {
      if (globalThis.document?.visibilityState === "visible" && hasPendingRefreshHintRef.current) {
        startRefreshRetryWindow();
      }
    };

    globalThis.addEventListener("message", handleMessage);
    globalThis.document?.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      unsubscribeStorage();
      clearRefreshRetryWindow();
      globalThis.removeEventListener("message", handleMessage);
      globalThis.document?.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [resolvedDomain, resolvedSiteId, startRefreshRetryWindow, clearRefreshRetryWindow]);

  useEffect(() => {
    return () => {
      clearRefreshRetryWindow();
    };
  }, [clearRefreshRetryWindow]);

  useEffect(() => {
    const publishedSiteId = String(renderPayload?.site?.id || "").trim();
    if (!canRenderPublishedSite || !publishedSiteId || isMissingRequiredPage) {
      return undefined;
    }

    const viewport = getWebsiteAnalyticsViewport();

    return startWebsitePreviewLcpObserver({
      enabled: true,
      onReport: (durationMs) => {
        void recordPublicWebsiteAnalyticsEventSafely({
          siteId: publishedSiteId,
          domain: renderPayload?.domain?.domain || requestedDomain,
          eventType: WEBSITE_SITE_LCP_RECORDED_EVENT,
          payload: {
            surface: WEBSITE_ANALYTICS_SURFACE_LIVE,
            viewport,
            durationMs,
          },
        });
      },
    });
  }, [canRenderPublishedSite, isMissingRequiredPage, renderPayload, requestedDomain, refreshVersion]);

  if (isMissingRequiredPage) {
    return <PageNotFound />;
  }

  if (isLoading) {
    return (
      <main className={styles.publicPreviewPage}>
        <div className={styles.publicPreviewCanvas}>
          <WebsitePreviewSkeleton viewport={skeletonViewport} />
        </div>
      </main>
    );
  }

  if (canRenderPublishedSite && activeSiteProperty && !shownSiteProperty) {
    return (
      <SitePropertyLoadState
        state={sitePropertySnapshot.state}
        siteTitle={publicModel.site?.title}
        overviewHref={buildSiteHref(pageBasePath, [], pageSearch)}
        skeletonViewport={skeletonViewport}
        onRetry={sitePropertySnapshot.retry}
      />
    );
  }

  const isHomePage = isCurrentRequestSettled && !sitePropertyRoute && activePageKey === MAIN_SITE_PAGE_KEY;
  if (canRenderPublishedSite && isHomePage && servedSiteProperties.length > 0) {
    return (
      <EliteSitePropertiesHome
        siteModel={publicModel}
        siteProperties={servedSiteProperties}
        contentOverrides={renderPayload.contentOverrides}
        themeOverrides={renderPayload.themeOverrides}
        templateKey={templateId}
        siteId={String(renderPayload.site?.id || "")}
        pageBasePath={pageBasePath}
        pageSearch={pageSearch}
      />
    );
  }

  if (canRenderPublishedSite) {
    const publishedSitePageStyle = {
      "--website-surface-background": resolveWebsiteBackgroundColor(publicModel?.theme?.backgroundColor),
    };
    const publicPreviewPageClassName = `${styles.publicPreviewPage} ${
      isPanoramaTemplate ? styles.publicPreviewPagePanorama : ""
    }`.trim();
    const publicPreviewCanvasClassName = `${styles.publicPreviewCanvas} ${
      isPanoramaTemplate ? styles.publicPreviewCanvasWide : ""
    } ${isPanoramaTemplate ? styles.publicPreviewCanvasFlush : ""}`.trim();
    const onlySiteProperty = routableSiteProperties.find((entry) => entry.isOnlyProperty);
    const onlyPropertyRequest = onlySiteProperty
      ? {
          buildRequestHref: (stay) =>
            buildSitePropertyRequestHref(pageBasePath, onlySiteProperty.slug, pageSearch, stay),
          initialStay: limitSitePropertyStayGuests(
            readSitePropertyStayQuery(locationSearch),
            resolveGuestCapacity(publicModel)
          ),
        }
      : {};
    const quoteContext = renderPayload?.site?.id
      ? { siteId: String(renderPayload.site.id), ...onlyPropertyRequest }
      : null;
    const SitePropertyPage = sitePropertyModel ? SITE_PROPERTY_PAGES[sitePropertyRoute.pageKind] : null;

    return (
      <main className={publicPreviewPageClassName} style={publishedSitePageStyle}>
        <div className={publicPreviewCanvasClassName}>
          {SitePropertyPage ? (
            <SitePropertyPage
              pageKind={sitePropertyRoute.pageKind}
              templateId={templateId}
              model={sitePropertyModel}
              property={shownSiteProperty}
              propertyRules={
                (shownSiteProperty.isMainProperty ? renderPayload.propertySnapshot : shownSiteProperty.propertySnapshot)
                  ?.rules
              }
              quoteContext={quoteContext}
              pageBasePath={pageBasePath}
              pageSearch={pageSearch}
            />
          ) : (
            <WebsiteTemplateSurface
              templateId={templateId}
              model={publicModel}
              showContactWidget={publicModel.visibility?.chatWidget ?? true}
              showBrowserChrome={false}
              enableScrollReveal={isPanoramaTemplate}
              quoteContext={quoteContext}
              activePageKey={activePageKey}
              pageBasePath={pageBasePath}
              pageSearch={pageSearch}
              bookingHref={buildSiteBookingHref({
                property: servedSiteProperties.find((entry) => entry.isMainProperty),
                quoteContext,
                model: publicModel,
                pageBasePath,
                pageSearch,
              })}
            />
          )}
        </div>
      </main>
    );
  }

  return (
    <main className={styles.publicPreviewStatePage}>
      <section className={`${styles.publicPreviewStateCard} ${styles.publicPreviewErrorCard}`.trim()}>
        <p className={styles.publicPreviewEyebrow}>Published website</p>
        <h1 className={styles.publicPreviewErrorTitle}>{unavailableWebsiteTitle}</h1>
        <p className={styles.publicPreviewErrorCopy}>{loadError || "This published website is not available."}</p>
        <div className={styles.publicPreviewActionRow}>
          <button
            type="button"
            className={styles.publicPreviewActionButton}
            onClick={() => {
              globalThis.location.assign(recoveryHref);
            }}
          >
            {recoveryLabel}
          </button>
        </div>
      </section>
    </main>
  );
}

WebsitePublicSitePage.propTypes = {
  onSitePagesLoaded: PropTypes.func,
  requiresActivePage: PropTypes.bool,
};

export default WebsitePublicSitePage;
