import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import PropTypes from "prop-types";
import { createPortal } from "react-dom";
import { useInRouterContext, useLocation } from "react-router-dom";
import MenuRoundedIcon from "@mui/icons-material/MenuRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import styles from "../WebsiteTemplatePreview.module.scss";
import { getScrollRevealProps } from "../animations/scrollRevealProps";
import { revealDeferredSections } from "../animations/revealDeferredSections";
import { getAmenityIconNode } from "../amenityIconRegistry";
import {
  getInteractiveTargetProps,
  getPreviewTargetMarkerProps,
  TemplateAvailabilityCalendar,
  TemplateImageSlotVisual,
  TemplateTopBar,
} from "./templateSharedSections";
import PanoramaPageLink from "./PanoramaPageLink";
import { buildPanoramaContactContent } from "./panoramaContactContent";
import PanoramaEliteSitePage from "./elite/PanoramaEliteSitePage";
import EliteFooter from "./elite/EliteFooter";
import EliteSitePropertyPage from "./elite/EliteSitePropertyPage";
import EliteSitePropertyRequestPage from "./elite/EliteSitePropertyRequestPage";
import EliteSitePropertySentPage from "./elite/EliteSitePropertySentPage";
import { isEliteRestyledPage, resolveEliteHeaderTone, resolveEliteLocation } from "./elite/eliteSitePageContent";
import {
  amenityPropType,
  amenitiesSectionPropType,
  availabilityPropType,
  calendarSectionPropType,
  callToActionPropType,
  contactSectionPropType,
  copyItemPropType,
  galleryPropType,
  gallerySectionPropType,
  heroPropType,
  hostPropType,
  mediaPropType,
  residenceSectionPropType,
  sitePagesPropType,
  sitePropType,
  sitePropertyPagePropType,
  templateInteractionPropTypes,
  visibilityPropType,
  quoteContextPropType,
} from "./templatePropTypes";
import {
  DEFAULT_WEBSITE_CONTACT_SECTION_TITLE,
  resolveWebsiteContactAccentColor,
  resolveWebsiteContactBackgroundColor,
  resolveWebsiteContactSectionCopy,
} from "../../config/websiteContactSectionConfig";
import { getDefaultWebsiteCalendarTitle } from "../../config/websiteCalendarSectionConfig";
import { resolveQuotePanelSiteId } from "../booking/quotePanelGate";
import { resolveWebsiteResidencePanelColor } from "../../config/websiteResidenceSectionConfig";
import { resolveWebsiteGalleryPanelColor } from "../../config/websiteGallerySectionConfig";
import {
  MAX_WEBSITE_CONFIGURABLE_AMENITIES,
  resolveWebsiteAmenityIconColor,
} from "../../config/websiteAmenitiesConfig";
import { resolveWebsiteHeroContentAlignment } from "../../config/websiteHeroSectionConfig";
import {
  MAIN_SITE_PAGE_KEY,
  buildSitePageHref,
  hasActiveSitePages,
  listSitePageMenuItems,
  resolvePanoramaPageSections,
} from "../websitePages";
import { SITE_PROPERTY_PAGE_KINDS } from "../websiteSiteProperties";
import { formatClockTime } from "../formatClockTime";

const PANORAMA_TOP_BAR_SOLID_THRESHOLD_PX = 24;
const PANORAMA_TOP_BAR_SELECTOR = "[data-panorama-top-bar]";
const PANORAMA_TOP_BAR_INNER_SELECTOR = "[data-panorama-top-bar-inner]";
const PANORAMA_TOP_BAR_SCROLL_OFFSET_PX = 18;
const PANORAMA_AMENITY_CATEGORY_LABELS = Object.freeze({
  EcoFriendly: "Eco Friendly",
  ExtraServices: "Extra Services",
  FamilyFriendly: "Family Friendly",
  LivingArea: "Living Area",
});
const PANORAMA_RESIDENCE_SECTION_LABEL = "The residence";
const PANORAMA_JOURNEY_SECTION_LABEL = "The stay";
const PANORAMA_BOOK_NAV_LABEL = "Book";
const SITE_PROPERTY_FLOW_PAGES = Object.freeze({
  [SITE_PROPERTY_PAGE_KINDS.request]: EliteSitePropertyRequestPage,
  [SITE_PROPERTY_PAGE_KINDS.sent]: EliteSitePropertySentPage,
});
const loadPhotoBrowserOverlay = () => import("../../../../../components/gallery/PhotoBrowserOverlay");
const LazyPhotoBrowserOverlay = lazy(loadPhotoBrowserOverlay);

const hexToRgbChannels = (hexColor) => {
  const normalizedHexColor = resolveWebsiteContactAccentColor(hexColor).slice(1);
  const redChannel = Number.parseInt(normalizedHexColor.slice(0, 2), 16);
  const greenChannel = Number.parseInt(normalizedHexColor.slice(2, 4), 16);
  const blueChannel = Number.parseInt(normalizedHexColor.slice(4, 6), 16);
  return `${redChannel} ${greenChannel} ${blueChannel}`;
};

const scrollToPanoramaTarget = (targetElement) => {
  revealDeferredSections(
    globalThis.document,
    styles.panoramaDeferredRenderSection,
    styles.panoramaDeferredRenderSectionRevealed
  );

  const topBarElement = globalThis.document.querySelector(PANORAMA_TOP_BAR_SELECTOR);
  const topBarInnerElement =
    topBarElement?.querySelector(PANORAMA_TOP_BAR_INNER_SELECTOR) || topBarElement;
  const topBarHeight = topBarInnerElement?.getBoundingClientRect().height || 0;
  const prefersReducedMotion =
    typeof globalThis.matchMedia === "function" &&
    globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const nextScrollTop =
    targetElement.getBoundingClientRect().top +
    globalThis.scrollY -
    topBarHeight -
    PANORAMA_TOP_BAR_SCROLL_OFFSET_PX;

  globalThis.scrollTo({
    top: Math.max(0, nextScrollTop),
    behavior: prefersReducedMotion ? "auto" : "smooth",
  });
};

const handlePanoramaNavItemClick = (href, onAfterNavigate = undefined) => (event) => {
  const normalizedHref = String(href || "").trim();
  if (!normalizedHref.startsWith("#")) {
    return;
  }

  const targetId = normalizedHref.slice(1);
  const targetElement = globalThis.document?.getElementById(targetId);
  if (!targetElement) {
    return;
  }

  event.preventDefault();

  if (globalThis.history && typeof globalThis.history.replaceState === "function") {
    globalThis.history.replaceState(globalThis.history.state, "", normalizedHref);
  }

  scrollToPanoramaTarget(targetElement);
  onAfterNavigate?.();
};

function PanoramaAvailabilityScrollAfterPageChange({ pageKey }) {
  const { hash } = useLocation();

  useEffect(() => {
    if (pageKey !== MAIN_SITE_PAGE_KEY || hash !== PANORAMA_AVAILABILITY_ANCHOR) {
      return;
    }

    const availabilityElement = globalThis.document?.getElementById(PANORAMA_AVAILABILITY_SECTION_ID);
    if (availabilityElement) {
      scrollToPanoramaTarget(availabilityElement);
    }
  }, [pageKey, hash]);

  return null;
}

PanoramaAvailabilityScrollAfterPageChange.propTypes = {
  pageKey: PropTypes.string.isRequired,
};

const renderPanoramaNavItem = (
  { href, label, isPageLink = false, isCurrentPage = false },
  isInteractivePreview,
  onAfterNavigate = undefined
) => {
  const ariaCurrent = isCurrentPage ? "page" : undefined;
  if (isInteractivePreview) {
    return (
      <span key={href} aria-current={ariaCurrent}>
        {label}
      </span>
    );
  }

  if (isPageLink) {
    return (
      <PanoramaPageLink key={href} href={href} ariaCurrent={ariaCurrent} onNavigate={onAfterNavigate}>
        {label}
      </PanoramaPageLink>
    );
  }

  return (
    <a key={href} href={href} onClick={handlePanoramaNavItemClick(href, onAfterNavigate)}>
      {label}
    </a>
  );
};

const buildPanoramaGallerySlots = (model) => {
  const galleryImages = Array.isArray(model.gallery?.images) ? model.gallery.images.filter(Boolean) : [];

  if (galleryImages.length > 0) {
    return galleryImages.slice(0, 6).map((imageUrl, index) => ({
      key: `${model.site.title}-${index}-${imageUrl}`,
      alt: `${model.hero.title} view ${index + 1}`,
      slot: { kind: "gallery", index, sectionId: "gallery" },
    }));
  }

  const heroImage = String(model.media?.heroImage || "").trim();
  if (!heroImage) {
    return [];
  }

  return [
    {
      key: `${model.site.title}-hero-fallback`,
      alt: model.hero.title,
      slot: { kind: "hero", sectionId: "gallery" },
    },
  ];
};

const formatPanoramaAmenityCategory = (value) => {
  const normalizedValue = String(value || "").trim();
  return PANORAMA_AMENITY_CATEGORY_LABELS[normalizedValue] || normalizedValue || "Amenities";
};

const resolvePanoramaNavLabel = (value, fallbackLabel) => String(value || "").trim() || fallbackLabel;
const buildPanoramaDeferredSectionClassName = (baseClassName, shouldDeferContent = false) =>
  `${baseClassName} ${shouldDeferContent ? styles.panoramaDeferredRenderSection : ""}`.trim();

const getAmenityMatchKey = (amenity) => {
  const normalizedId = String(amenity?.id || "").trim();
  if (normalizedId) {
    return normalizedId.toLowerCase();
  }

  return String(amenity?.label || "").trim().toLowerCase();
};

const mergePanoramaModalAmenities = (configuredAmenities = [], importedAmenities = []) => {
  const normalizedConfiguredAmenities = Array.isArray(configuredAmenities) ? configuredAmenities : [];
  const normalizedImportedAmenities = Array.isArray(importedAmenities) ? importedAmenities : [];
  const configuredAmenityMap = new Map(
    normalizedConfiguredAmenities
      .map((amenity) => [getAmenityMatchKey(amenity), amenity])
      .filter(([amenityKey]) => Boolean(amenityKey))
  );
  const mergedAmenities = normalizedImportedAmenities.map((amenity) => {
    const amenityKey = getAmenityMatchKey(amenity);
    return configuredAmenityMap.get(amenityKey) || amenity;
  });
  const seenAmenityKeys = new Set(mergedAmenities.map((amenity) => getAmenityMatchKey(amenity)).filter(Boolean));
  const configuredOnlyAmenities = normalizedConfiguredAmenities.filter((amenity) => {
    const amenityKey = getAmenityMatchKey(amenity);
    if (!amenityKey || seenAmenityKeys.has(amenityKey)) {
      return false;
    }

    seenAmenityKeys.add(amenityKey);
    return true;
  });

  return [...mergedAmenities, ...configuredOnlyAmenities];
};

const buildPanoramaViewState = (model) => {
  const configuredAmenities = Array.isArray(model.amenities?.all) ? model.amenities.all : [];
  const importedAmenities = Array.isArray(model.amenities?.imported)
    ? model.amenities.imported
    : configuredAmenities;
  const allAmenities = mergePanoramaModalAmenities(configuredAmenities, importedAmenities);
  let featuredAmenities = [];

  if (configuredAmenities.length > 0) {
    featuredAmenities = configuredAmenities.slice(0, MAX_WEBSITE_CONFIGURABLE_AMENITIES);
  } else if (Array.isArray(model.amenities?.featured)) {
    featuredAmenities = model.amenities.featured.slice(0, MAX_WEBSITE_CONFIGURABLE_AMENITIES);
  }

  return {
    showTopBar: model.visibility?.topBar !== false,
    showTrustCards: model.visibility?.trustCards !== false,
    showGallerySection: model.visibility?.gallerySection !== false,
    showAmenitiesPanel: model.visibility?.amenitiesPanel !== false,
    showAvailabilityCalendar: model.visibility?.availabilityCalendar !== false,
    showCallToAction: model.visibility?.callToAction !== false,
    showJourneyStops: model.visibility?.journeyStops !== false,
    showContactSection: model.visibility?.contactSection !== false,
    gallerySlots: buildPanoramaGallerySlots(model),
    allAmenities,
    amenityIconColor: resolveWebsiteAmenityIconColor(
      model.amenities?.iconColor,
      "panorama-landing"
    ),
    residenceCards: [
      ...(Array.isArray(model.stay?.stats) ? model.stay.stats.slice(0, 4) : []),
      {
        id: "residence-minimum-stay",
        label: "Minimum stay",
        value: model.stay?.minimumStayLabel,
      },
      {
        id: "residence-check-in",
        label: "Check-in",
        value: formatClockTime(model.stay?.checkInLabel),
      },
      {
        id: "residence-check-out",
        label: "Check-out",
        value: formatClockTime(model.stay?.checkOutLabel),
      },
    ].filter((item) => Boolean(item?.value)),
    featuredTrustCards: Array.isArray(model.trustCards) ? model.trustCards.slice(0, 3) : [],
    featuredAmenities,
    featuredJourneyStops: Array.isArray(model.journeyStops) ? model.journeyStops.slice(0, 3) : [],
  };
};

const usePanoramaTopBarSolidState = (enabled, pageKey) => {
  const heroSectionRef = useRef(null);
  const [isTopBarSolid, setIsTopBarSolid] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setIsTopBarSolid(false);
      return undefined;
    }

    const heroSectionNode = heroSectionRef.current;
    if (!heroSectionNode) {
      return undefined;
    }

    let animationFrameId = 0;

    const updateTopBarState = () => {
      animationFrameId = 0;
      const nextIsTopBarSolid =
        heroSectionNode.getBoundingClientRect().top <= -PANORAMA_TOP_BAR_SOLID_THRESHOLD_PX;

      setIsTopBarSolid((currentIsTopBarSolid) =>
        currentIsTopBarSolid === nextIsTopBarSolid ? currentIsTopBarSolid : nextIsTopBarSolid
      );
    };

    const queueTopBarStateUpdate = () => {
      if (animationFrameId) {
        return;
      }

      if (typeof globalThis.requestAnimationFrame === "function") {
        animationFrameId = globalThis.requestAnimationFrame(updateTopBarState);
        return;
      }

      updateTopBarState();
    };

    queueTopBarStateUpdate();
    globalThis.addEventListener("scroll", queueTopBarStateUpdate, { passive: true });
    globalThis.addEventListener("resize", queueTopBarStateUpdate);

    return () => {
      if (animationFrameId && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(animationFrameId);
      }

      globalThis.removeEventListener("scroll", queueTopBarStateUpdate);
      globalThis.removeEventListener("resize", queueTopBarStateUpdate);
    };
  }, [enabled, pageKey]);

  return {
    heroSectionRef,
    isTopBarSolid,
  };
};

const buildPanoramaPageState = (sitePages, activePageKey) => {
  if (!hasActiveSitePages(sitePages)) {
    return null;
  }

  const menuItems = listSitePageMenuItems(sitePages);
  const currentPage =
    menuItems.find((item) => item.key === activePageKey) || menuItems.find((item) => item.key === MAIN_SITE_PAGE_KEY);

  return {
    menuItems,
    currentPage,
    sections: resolvePanoramaPageSections(sitePages, currentPage.key),
  };
};

const buildPanoramaPageNavItems = (pageState, pageBasePath, pageSearch, viewState, currentPageHref, bookingHref) => {
  const isMainPage = pageState.currentPage.key === MAIN_SITE_PAGE_KEY;
  const mainPageHref = buildSitePageHref(pageBasePath, MAIN_SITE_PAGE_KEY, pageSearch);
  const availabilityHref = isMainPage ? PANORAMA_AVAILABILITY_ANCHOR : `${mainPageHref}${PANORAMA_AVAILABILITY_ANCHOR}`;
  const bookHref = bookingHref ?? availabilityHref;
  const showsBook = bookingHref === null ? viewState.showAvailabilityCalendar : bookingHref !== "";

  return [
    ...pageState.menuItems.map((item) => ({
      href:
        item.key === pageState.currentPage.key && currentPageHref
          ? currentPageHref
          : buildSitePageHref(pageBasePath, item.key, pageSearch),
      label: item.navLabel,
      isPageLink: true,
      isCurrentPage: item.key === pageState.currentPage.key,
    })),
    ...(showsBook ? [{ href: bookHref, label: PANORAMA_BOOK_NAV_LABEL, isPageLink: !isMainPage }] : []),
  ];
};

const buildPanoramaNavItems = (model, viewState) =>
  [
    { href: "#overview", label: "Overview" },
    {
      href: "#about",
      label: resolvePanoramaNavLabel(model.residenceSection?.title, PANORAMA_RESIDENCE_SECTION_LABEL),
    },
    ...(viewState.showGallerySection && viewState.gallerySlots.length > 0
      ? [{
        href: "#gallery",
        label: resolvePanoramaNavLabel(model.gallerySection?.title, "Gallery"),
      }]
      : []),
    ...(viewState.showAmenitiesPanel && viewState.featuredAmenities.length > 0
      ? [{
        href: "#features",
        label: resolvePanoramaNavLabel(model.amenitiesSection?.title, "Amenities"),
      }]
      : []),
    ...(viewState.showJourneyStops && viewState.featuredJourneyStops.length > 0
      ? [{ href: "#lifestyle", label: PANORAMA_JOURNEY_SECTION_LABEL }]
      : []),
    ...(viewState.showAvailabilityCalendar
      ? [{
        href: "#availability",
        label: resolvePanoramaNavLabel(
          model.calendarSection?.title,
          getDefaultWebsiteCalendarTitle("panorama-landing")
        ),
      }]
      : []),
    ...(viewState.showContactSection
      ? [{
        href: "#contact",
        label: resolvePanoramaNavLabel(
          resolveWebsiteContactSectionCopy(model.contactSection).title,
          DEFAULT_WEBSITE_CONTACT_SECTION_TITLE
        ),
      }]
      : []),
  ];

function PanoramaAmenitiesModal({ amenities, amenityIconColor, onClose }) {
  const groupedAmenities = useMemo(
    () =>
      Object.entries(
        amenities.reduce((categories, amenity) => {
          const categoryKey = String(amenity?.category || "Amenities").trim() || "Amenities";
          if (!categories[categoryKey]) {
            categories[categoryKey] = [];
          }

          categories[categoryKey].push(amenity);
          return categories;
        }, {})
      ).sort(([leftCategory], [rightCategory]) => leftCategory.localeCompare(rightCategory)),
    [amenities]
  );

  useEffect(() => {
    if (typeof document === "undefined") {
      return undefined;
    }

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  if (typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <dialog
      open
      className={styles.panoramaAmenitiesModalOverlay}
      aria-labelledby="panorama-amenities-modal-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <button
        type="button"
        className={styles.panoramaAmenitiesModalBackdrop}
        onClick={onClose}
        aria-label="Close amenities panel"
        tabIndex={-1}
      />
      <div className={styles.panoramaAmenitiesModal}>
        <button
          type="button"
          className={styles.panoramaAmenitiesModalCloseButton}
          onClick={onClose}
          aria-label="Close amenities panel"
        >
          x
        </button>

        <h3 id="panorama-amenities-modal-title" className={styles.panoramaAmenitiesModalTitle}>
          Amenities
        </h3>

        <div className={styles.panoramaAmenitiesModalGroups}>
          {groupedAmenities.map(([category, categoryAmenities]) => (
            <section key={category} className={styles.panoramaAmenitiesModalGroup}>
              <h4 className={styles.panoramaAmenitiesModalCategoryTitle}>
                {formatPanoramaAmenityCategory(category)}
              </h4>

              <div className={styles.panoramaAmenitiesModalItems}>
                {categoryAmenities.map((amenity) => {
                  const amenityIcon = getAmenityIconNode(amenity.iconAmenityId || amenity.id, {
                    className: styles.panoramaAmenitiesModalItemIconGlyph,
                    "aria-hidden": true,
                    focusable: "false",
                    sx: {
                      color: amenityIconColor,
                      fontSize: 18,
                      padding: 0,
                    },
                  });

                  return (
                    <div key={amenity.id} className={styles.panoramaAmenitiesModalItem}>
                      {amenityIcon ? (
                        <span className={styles.panoramaAmenitiesModalItemIcon}>{amenityIcon}</span>
                      ) : null}
                      <span className={styles.panoramaAmenitiesModalItemLabel}>{amenity.label}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </dialog>,
    document.body
  );
}

PanoramaAmenitiesModal.propTypes = {
  amenities: PropTypes.arrayOf(amenityPropType).isRequired,
  amenityIconColor: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
};

const renderPanoramaTopBar = ({
  model,
  onSelectTarget,
  activeTargetId,
  isTopBarSolid,
  navItems,
  isNavDrawerOpen,
  onToggleNavDrawer,
  onCloseNavDrawer,
  eliteHeaderTone,
  brandHref,
}) => {
  const isInteractivePreview = Boolean(onSelectTarget);

  return (
    <div
      data-panorama-top-bar="true"
      className={`${styles.panoramaTopBarShell} ${
        isTopBarSolid ? styles.panoramaTopBarShellSolid : styles.panoramaTopBarShellTransparent
      } ${
        isInteractivePreview ? styles.panoramaTopBarShellInteractive : styles.panoramaTopBarShellPublic
      } ${eliteHeaderTone ? styles.panoramaTopBarShellElite : ""} ${
        eliteHeaderTone === "light" && !isTopBarSolid ? styles.panoramaTopBarShellEliteLight : ""
      }`.trim()}
    >
      <div data-panorama-top-bar-inner="true">
        <TemplateTopBar
          model={model}
          onSelectTarget={onSelectTarget}
          activeTargetId={activeTargetId}
          showMark={false}
          brandHref={brandHref}
        >
          <div className={styles.panoramaTopBarActions}>
            <div className={styles.templateTopBarNav}>
              {navItems.map((item) => renderPanoramaNavItem(item, isInteractivePreview))}
            </div>
            <button
              type="button"
              className={styles.panoramaTopBarMenuButton}
              onClick={onToggleNavDrawer}
              aria-label={isNavDrawerOpen ? "Close section menu" : "Open section menu"}
              aria-expanded={isNavDrawerOpen}
              aria-controls="panorama-site-menu"
            >
              {isNavDrawerOpen ? <CloseRoundedIcon fontSize="small" /> : <MenuRoundedIcon fontSize="small" />}
              <span>{isNavDrawerOpen ? "Close" : "Sections"}</span>
            </button>
          </div>
        </TemplateTopBar>
      </div>
      <button
        type="button"
        className={`${styles.panoramaTopBarDrawerOverlay} ${
          isNavDrawerOpen ? styles.panoramaTopBarDrawerOverlayOpen : ""
        }`.trim()}
        onClick={onCloseNavDrawer}
        aria-label="Close section menu"
        aria-hidden={!isNavDrawerOpen}
        disabled={!isNavDrawerOpen}
        tabIndex={isNavDrawerOpen ? 0 : -1}
      />
      <aside
        id="panorama-site-menu"
        className={`${styles.panoramaTopBarDrawer} ${
          isNavDrawerOpen ? styles.panoramaTopBarDrawerOpen : ""
        }`.trim()}
        aria-label="Website section navigation"
        aria-hidden={!isNavDrawerOpen}
      >
        <div className={styles.panoramaTopBarDrawerHeader}>
          <div className={styles.panoramaTopBarDrawerTitleBlock}>
            <span className={styles.panoramaTopBarDrawerLabel}>Sections</span>
            <strong className={styles.panoramaTopBarDrawerTitle}>{model.site.title}</strong>
          </div>
          <button
            type="button"
            className={styles.panoramaTopBarDrawerCloseButton}
            onClick={onCloseNavDrawer}
            aria-label="Close section menu"
          >
            <CloseRoundedIcon fontSize="small" />
          </button>
        </div>
        <nav className={styles.panoramaTopBarDrawerNav}>
          {navItems.map((item) =>
            renderPanoramaNavItem(item, isInteractivePreview, () => {
              onCloseNavDrawer();
            })
          )}
        </nav>
      </aside>
    </div>
  );
};

const renderPanoramaTrustCards = ({ featuredTrustCards, onSelectTarget, activeTargetId }) => {
  if (featuredTrustCards.length < 1) {
    return null;
  }

  return (
    <section
      {...getPreviewTargetMarkerProps(styles.panoramaTrustRail, "visibility.trustCards", activeTargetId)}
      {...getScrollRevealProps(120)}
    >
      {featuredTrustCards.map((card, index) => {
        const cardIcon = getAmenityIconNode(card.iconAmenityId, {
          className: styles.panoramaTrustCardIconGlyph,
          "aria-hidden": true,
          focusable: "false",
          sx: {
            color: "#7f6640",
            fontSize: 22,
            padding: 0,
          },
        });

        return (
          <article
            key={card.id}
            {...getInteractiveTargetProps(styles.panoramaTrustCard, onSelectTarget, {
              sectionId: "trustCards",
              targetId: `trustCards.${index}`,
            }, activeTargetId)}
          >
            {cardIcon ? <span className={styles.panoramaTrustCardIcon}>{cardIcon}</span> : null}
            <div className={styles.panoramaTrustCardCopy}>
              <p className={styles.panoramaTrustCardTitle}>{card.title}</p>
              <p className={styles.panoramaTrustCardDescription}>{card.description}</p>
            </div>
          </article>
        );
      })}
    </section>
  );
};

const PANORAMA_AVAILABILITY_ANCHOR = "#availability";
const LazyQuoteAvailabilitySection = lazy(() => import("../booking/QuoteAvailabilitySection"));

const PANORAMA_AVAILABILITY_SECTION_ID = "availability";

const renderPanoramaHeroCallToAction = ({ model, onSelectTarget, activeTargetId }) => {
  const callToActionNote = String(model.callToAction?.note || "").trim();
  const callToActionContent = (
    <>
      <strong className={styles.panoramaHeroPrimaryActionLabel}>
        {model.callToAction.label}
        <svg
          className={styles.panoramaHeroPrimaryActionArrow}
          viewBox="0 0 16 16"
          aria-hidden="true"
          focusable="false"
          data-testid="panorama-hero-cta-arrow"
        >
          <path
            d="M8 3v9m0 0 4-4m-4 4-4-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </strong>
      {callToActionNote ? <span>{callToActionNote}</span> : null}
    </>
  );

  if (onSelectTarget) {
    return (
      <div
        {...getInteractiveTargetProps(styles.panoramaHeroPrimaryAction, onSelectTarget, {
          sectionId: "common",
          targetId: "common.ctaLabel",
        }, activeTargetId)}
      >
        {callToActionContent}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`${styles.panoramaHeroPrimaryAction} ${styles.panoramaHeroPrimaryActionButton}`}
      data-preview-target-id="common.ctaLabel"
      onClick={handlePanoramaNavItemClick(PANORAMA_AVAILABILITY_ANCHOR)}
    >
      {callToActionContent}
    </button>
  );
};

const renderPanoramaHeroSection = ({
  model,
  onSelectTarget,
  activeTargetId,
  heroSectionRef,
  showTopBar,
  showCallToAction,
  showTrustCards,
  featuredTrustCards,
}) => {
  const heroContentAlignment = resolveWebsiteHeroContentAlignment(model?.hero?.contentAlignment);

  return (
    <section
      id="overview"
      ref={heroSectionRef}
      className={`${styles.panoramaEditorialHero} ${
        showTopBar ? styles.panoramaEditorialHeroWithTopBar : ""
      }`.trim()}
      {...getScrollRevealProps(60)}
    >
      <div className={styles.panoramaHeroBackdropShell}>
        <TemplateImageSlotVisual
          model={model}
          slot={{ kind: "hero", sectionId: "common" }}
          frameClassName={styles.panoramaHeroBackdropFrame}
          imageClassName={styles.panoramaHeroBackdrop}
          sourceVariantPreference="original-first"
          alt={model.hero.title}
          onSelectTarget={onSelectTarget}
          activeTargetId={activeTargetId}
        />
        <div className={styles.panoramaHeroOverlay} aria-hidden="true" />
        <div
          className={styles.panoramaHeroInner}
          data-panorama-hero-alignment={heroContentAlignment}
        >
          <div
            {...getPreviewTargetMarkerProps(
              styles.panoramaHeroCopyBlock,
              "common.heroContentAlignment",
              activeTargetId
            )}
            data-panorama-hero-alignment={heroContentAlignment}
          >
            <p
              {...getInteractiveTargetProps(styles.panoramaHeroEyebrow, onSelectTarget, {
                sectionId: "common",
                targetId: "common.heroEyebrow",
              }, activeTargetId)}
            >
              {model.hero.eyebrow}
            </p>
            <h1
              {...getInteractiveTargetProps(styles.panoramaHeroHeadline, onSelectTarget, {
                sectionId: "common",
                targetId: "common.heroTitle",
              }, activeTargetId)}
            >
              {model.hero.title}
            </h1>

            <div
              className={styles.panoramaHeroActionRow}
              data-panorama-hero-alignment={heroContentAlignment}
            >
              {showCallToAction ? renderPanoramaHeroCallToAction({ model, onSelectTarget, activeTargetId }) : null}
            </div>
          </div>
        </div>
      </div>

      {showTrustCards ? renderPanoramaTrustCards({ featuredTrustCards, onSelectTarget, activeTargetId }) : null}
    </section>
  );
};

const renderPanoramaResidenceSection = ({
  model,
  onSelectTarget,
  activeTargetId,
  residenceCards,
}) => {
  const residenceRevealProps = getScrollRevealProps(80);
  const residencePanelStyle = model.residenceSection?.showPanel
    ? {
        backgroundColor: resolveWebsiteResidencePanelColor(model.residenceSection?.panelColor),
      }
    : undefined;
  const residenceSectionStyle = residencePanelStyle
    ? {
        ...residenceRevealProps.style,
        ...residencePanelStyle,
      }
    : residenceRevealProps.style;

  return (
    <section
      id="about"
      {...getInteractiveTargetProps(
        `${styles.panoramaResidenceSection} ${
          model.residenceSection?.showPanel ? styles.panoramaResidenceSectionPanel : ""
        }`.trim(),
        onSelectTarget,
        {
          sectionId: "residence",
          targetId: "residence.showPanel",
        },
        activeTargetId
      )}
      {...residenceRevealProps}
      style={residenceSectionStyle}
    >
      <div className={`${styles.sectionHeading} ${styles.panoramaResidenceHeading}`.trim()}>
        <p
          {...getInteractiveTargetProps(styles.panoramaResidenceEyebrow, onSelectTarget, {
            sectionId: "residence",
            targetId: "residence.title",
          }, activeTargetId)}
        >
          {model.residenceSection?.title || "The residence"}
        </p>
        <h2
          {...getInteractiveTargetProps(styles.panoramaResidenceHeadline, onSelectTarget, {
            sectionId: "residence",
            targetId: "residence.headline",
          }, activeTargetId)}
        >
          {model.residenceSection?.headline || "Designed to present the stay with clarity and confidence"}
        </h2>
      </div>

    <div className={styles.panoramaResidenceGrid}>
      <div className={styles.panoramaResidenceVisualColumn}>
        <TemplateImageSlotVisual
          model={model}
          slot={{ kind: "residence" }}
          frameClassName={styles.panoramaResidenceVisualFrame}
          imageClassName={styles.panoramaResidenceImage}
          enableHoverEffect
          alt={`${model.hero.title} residence view`}
          onSelectTarget={onSelectTarget}
          activeTargetId={activeTargetId}
        />
      </div>

        <div className={styles.panoramaResidenceCopy}>
          <p
            {...getInteractiveTargetProps(styles.heroDescription, onSelectTarget, {
              sectionId: "residence",
              targetId: "residence.description",
            }, activeTargetId)}
          >
            {model.hero.description}
          </p>
        </div>
      </div>

      {residenceCards.length > 0 ? (
        <div className={styles.panoramaResidenceCardRail}>
          {residenceCards.map((item) => (
            <div key={item.id} className={`${styles.inlineStat} ${styles.panoramaResidenceCard}`.trim()}>
              <span className={styles.statLabel}>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
};

const renderPanoramaGallerySection = ({
  model,
  gallerySlots,
  onSelectTarget,
  activeTargetId,
  onOpenGalleryBrowser,
  canOpenGalleryBrowser = true,
  shouldDeferContent = false,
}) => {
  if (gallerySlots.length < 1) {
    return null;
  }

  const galleryRevealProps = getScrollRevealProps(100);
  const showGalleryPanel = model.gallerySection?.showPanel !== false;
  const galleryPanelStyle = showGalleryPanel
    ? {
        backgroundColor: resolveWebsiteGalleryPanelColor(
          model.gallerySection?.panelColor,
          "panorama-landing"
        ),
      }
    : undefined;
  const gallerySectionStyle = galleryPanelStyle
    ? {
        ...galleryRevealProps.style,
        ...galleryPanelStyle,
      }
    : galleryRevealProps.style;

  return (
    <section
      id="gallery"
      {...getInteractiveTargetProps(
        buildPanoramaDeferredSectionClassName(
          `${styles.panoramaGallerySection} ${
            showGalleryPanel ? styles.panoramaGallerySectionPanel : ""
          }`.trim(),
          shouldDeferContent
        ),
        onSelectTarget,
        {
          sectionId: "gallery",
          targetId: "gallery.visibility",
        },
        activeTargetId
      )}
      {...galleryRevealProps}
      style={gallerySectionStyle}
    >
      <div className={styles.panoramaGalleryHeading}>
        <p
          {...getInteractiveTargetProps(styles.sectionEyebrow, onSelectTarget, {
            sectionId: "gallery",
            targetId: "gallery.title",
          }, activeTargetId)}
        >
          {model.gallerySection?.title || "Gallery"}
        </p>
        <h2
          {...getInteractiveTargetProps(styles.panoramaGalleryHeadingTitle, onSelectTarget, {
            sectionId: "gallery",
            targetId: "gallery.description",
          }, activeTargetId)}
        >
          {model.gallerySection?.description || "A more editorial presentation of the property"}
        </h2>
      </div>

      <div className={styles.panoramaGalleryGrid}>
        {gallerySlots.map((slot, index) => (
          <TemplateImageSlotVisual
            key={slot.key}
            model={model}
            slot={slot.slot}
            frameClassName={styles.panoramaGalleryTileFrame}
            imageClassName={styles.panoramaGalleryTile}
            enableHoverEffect
            alt={slot.alt}
            onSelectTarget={onSelectTarget}
            onActivate={canOpenGalleryBrowser ? () => onOpenGalleryBrowser(index) : undefined}
            activeTargetId={activeTargetId}
          />
        ))}
      </div>

      {canOpenGalleryBrowser &&
      Array.isArray(model.media?.galleryImages) &&
      model.media.galleryImages.length > 0 ? (
        <div className={styles.panoramaGalleryActions}>
          <button
            type="button"
            className={styles.panoramaAmenityShowAllButton}
            onClick={(event) => {
              event.stopPropagation();
              onOpenGalleryBrowser(0);
            }}
          >
            {model.gallerySection?.browseLabel || "Browse"}
          </button>
        </div>
      ) : null}
    </section>
  );
};

const renderPanoramaDetailsSection = ({
  showAmenitiesPanel,
  amenitiesSection,
  featuredAmenities,
  allAmenities,
  amenityIconColor,
  onSelectTarget,
  activeTargetId,
  onShowAllAmenities,
  shouldDeferContent = false,
}) => {
  if (!showAmenitiesPanel || featuredAmenities.length < 1) {
    return null;
  }

  return (
    <section
      id="features"
      {...getInteractiveTargetProps(
        buildPanoramaDeferredSectionClassName(styles.panoramaAmenitiesSection, shouldDeferContent),
        onSelectTarget,
        {
          sectionId: "amenities",
          targetId: "visibility.amenitiesPanel",
        },
        activeTargetId
      )}
      {...getScrollRevealProps(120)}
    >
      <div className={styles.panoramaAmenityIntro}>
        <p
          {...getInteractiveTargetProps(styles.panoramaAmenityEyebrow, onSelectTarget, {
            sectionId: "amenities",
            targetId: "amenities.title",
          }, activeTargetId)}
        >
          {amenitiesSection?.title || "Amenities"}
        </p>
        <h2
          {...getInteractiveTargetProps(styles.panoramaAmenityTitle, onSelectTarget, {
            sectionId: "amenities",
            targetId: "amenities.description",
          }, activeTargetId)}
        >
          {amenitiesSection?.description || "Every Detail Considered"}
        </h2>
        <span className={styles.panoramaAmenityDivider} aria-hidden="true" />
      </div>

      <div className={styles.panoramaAmenityGrid}>
        {featuredAmenities.map((amenity, index) => {
          const amenityIcon = getAmenityIconNode(amenity.iconAmenityId || amenity.id, {
            className: styles.panoramaAmenityIconGlyph,
            "aria-hidden": true,
            focusable: "false",
            sx: {
              color: amenityIconColor,
              fontSize: 22,
              padding: 0,
            },
          });

          return (
            <div
              key={amenity.id}
              data-panorama-amenity-card="true"
              {...getInteractiveTargetProps(styles.panoramaAmenityCard, onSelectTarget, {
                sectionId: "amenities",
                targetId: `amenities.${index}`,
              }, activeTargetId)}
            >
              <span className={styles.panoramaAmenityIcon}>
                {amenityIcon}
              </span>
              <span className={styles.panoramaAmenityLabel}>{amenity.label}</span>
            </div>
          );
        })}
      </div>

      {allAmenities.length > 0 ? (
        <div className={styles.panoramaAmenityActions}>
          <button
            type="button"
            data-panorama-amenities-show-all="true"
            className={styles.panoramaAmenityShowAllButton}
            onClick={(event) => {
              event.stopPropagation();
              onShowAllAmenities();
            }}
          >
            Show all
          </button>
        </div>
      ) : null}
    </section>
  );
};

const renderPanoramaJourneySection = ({
  featuredJourneyStops,
  onSelectTarget,
  activeTargetId,
  shouldDeferContent = false,
}) => {
  if (featuredJourneyStops.length < 1) {
    return null;
  }

  return (
    <section
      id="lifestyle"
      className={buildPanoramaDeferredSectionClassName(styles.sectionCard, shouldDeferContent)}
      {...getScrollRevealProps(140)}
    >
      <div className={styles.sectionHeading}>
        <p className={styles.sectionEyebrow}>The stay</p>
        <h2>From first impression to arrival, the flow stays easy to follow</h2>
      </div>

      <div
        {...getPreviewTargetMarkerProps(styles.panoramaJourneyGrid, "visibility.journeyStops", activeTargetId)}
      >
        {featuredJourneyStops.map((stop, index) => (
          <article
            key={stop.id}
            {...getInteractiveTargetProps(styles.panoramaJourneyCard, onSelectTarget, {
              sectionId: "journeyStops",
              targetId: `journeyStops.${index}`,
            }, activeTargetId)}
          >
            <span className={styles.panoramaJourneyIndex}>0{index + 1}</span>
            <p className={styles.panoramaJourneyTitle}>{stop.title}</p>
            <p className={styles.panoramaJourneyDescription}>{stop.description}</p>
          </article>
        ))}
      </div>
    </section>
  );
};

const renderPanoramaContactSection = ({
  model,
  onSelectTarget,
  activeTargetId,
  shouldDeferContent = false,
}) => {
  const { contactTitle, contactCaption, contactDescription, hostName, hostInitial, hostProfileImage } =
    buildPanoramaContactContent(model);
  const accentColor = resolveWebsiteContactAccentColor(model.contactSection?.accentColor);
  const backgroundColor = resolveWebsiteContactBackgroundColor(model.contactSection?.backgroundColor);
  const contactSectionStyle = {
    "--panorama-contact-accent": accentColor,
    "--panorama-contact-accent-rgb": hexToRgbChannels(accentColor),
    "--panorama-contact-background": backgroundColor,
    "--panorama-contact-background-rgb": hexToRgbChannels(backgroundColor),
  };

  return (
    <section
      id="contact"
      className={buildPanoramaDeferredSectionClassName(styles.panoramaContactShell, shouldDeferContent)}
      {...getScrollRevealProps(180)}
    >
      <div
        {...getPreviewTargetMarkerProps(
          styles.panoramaContactSection,
          "contact.backgroundColor",
          activeTargetId
        )}
        style={contactSectionStyle}
      >
        <div className={styles.panoramaContactCopy}>
          <p
            {...getInteractiveTargetProps(styles.panoramaContactEyebrow, onSelectTarget, {
              sectionId: "contact",
              targetId: "contact.title",
            }, activeTargetId)}
          >
            {contactTitle}
          </p>
          <h2
            {...getInteractiveTargetProps(styles.panoramaContactTitle, onSelectTarget, {
              sectionId: "contact",
              targetId: "contact.caption",
            }, activeTargetId)}
          >
            {contactCaption}
          </h2>
          <p
            {...getInteractiveTargetProps(styles.panoramaContactDescription, onSelectTarget, {
              sectionId: "contact",
              targetId: "contact.description",
            }, activeTargetId)}
          >
            {contactDescription}
          </p>
        </div>

        <div className={styles.panoramaHostCard}>
          <div
            {...getInteractiveTargetProps(styles.panoramaHostAvatarShell, onSelectTarget, {
              sectionId: "contact",
              targetId: "contact.avatarImage",
            }, activeTargetId)}
          >
            {hostProfileImage ? (
              <img src={hostProfileImage} alt={hostName} className={styles.panoramaHostAvatar} />
            ) : (
              <span className={styles.panoramaHostAvatarFallback} aria-hidden="true">
                {hostInitial}
              </span>
            )}
          </div>
          <div className={styles.panoramaHostCopy}>
            <span className={styles.panoramaHostLabel}>Hosted by</span>
            <h2 className={styles.panoramaHostName}>{hostName}</h2>
          </div>
        </div>
      </div>
    </section>
  );
};

export default function PanoramaLandingTemplate({
  model,
  onSelectTarget,
  activeTargetId,
  quoteContext = null,
  activePageKey = MAIN_SITE_PAGE_KEY,
  pageBasePath = "",
  pageSearch = "",
  currentPageHref = "",
  sitePropertyPage = null,
  bookingHref = null,
}) {
  const viewState = useMemo(() => buildPanoramaViewState(model), [model]);
  const pageState = useMemo(
    () => buildPanoramaPageState(model.sitePages, activePageKey),
    [model.sitePages, activePageKey]
  );
  const currentPageKey = sitePropertyPage?.pageKey || pageState?.currentPage.key;
  const elitePageKey = isEliteRestyledPage(currentPageKey) ? currentPageKey : "";
  const eliteHeaderTone = elitePageKey
    ? sitePropertyPage?.headerTone || resolveEliteHeaderTone(model.media, elitePageKey)
    : "photo";
  const showsPageSection = (section) => !elitePageKey && (!pageState || pageState.sections.includes(section));
  const [showAmenitiesModal, setShowAmenitiesModal] = useState(false);
  const [isGalleryBrowserOpen, setIsGalleryBrowserOpen] = useState(false);
  const [galleryBrowserInitialIndex, setGalleryBrowserInitialIndex] = useState(0);
  const [isNavDrawerOpen, setIsNavDrawerOpen] = useState(false);
  const isInteractivePreview = Boolean(onSelectTarget);
  const quotePanelSiteId = resolveQuotePanelSiteId({ quoteContext, model, onSelectTarget });
  const canOpenGalleryBrowser = !isInteractivePreview;
  const isInRouter = useInRouterContext();
  const hasOtherPages = Boolean(pageState) || Boolean(quoteContext?.buildRequestHref);
  const canScrollAfterPageChange = hasOtherPages && isInRouter && !isInteractivePreview;
  const shouldDeferBelowFoldSections = !isInteractivePreview;
  const { heroSectionRef, isTopBarSolid } = usePanoramaTopBarSolidState(viewState.showTopBar, currentPageKey);
  const navItems =
    sitePropertyPage?.navItems ||
    (pageState
      ? buildPanoramaPageNavItems(pageState, pageBasePath, pageSearch, viewState, currentPageHref, bookingHref)
      : buildPanoramaNavItems(model, viewState));
  const handleOpenGalleryBrowser = (imageIndex = 0) => {
    if (!canOpenGalleryBrowser) {
      return;
    }

    const normalizedGalleryImages = Array.isArray(model.media?.galleryImages)
      ? model.media.galleryImages.filter(Boolean)
      : [];
    const maxGalleryIndex = Math.max(normalizedGalleryImages.length - 1, 0);
    const nextGalleryIndex = Number.isInteger(imageIndex) ? imageIndex : 0;

    void loadPhotoBrowserOverlay();
    setGalleryBrowserInitialIndex(Math.max(0, Math.min(nextGalleryIndex, maxGalleryIndex)));
    setIsGalleryBrowserOpen(true);
  };

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setIsNavDrawerOpen(false);
      }
    };

    globalThis.document?.addEventListener("keydown", handleKeyDown);
    return () => {
      globalThis.document?.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    setShowAmenitiesModal(false);
    setIsGalleryBrowserOpen(false);
    setIsNavDrawerOpen(false);
  }, [currentPageKey]);

  useEffect(() => {
    if (!isNavDrawerOpen) {
      return undefined;
    }

    const originalOverflow = globalThis.document?.body?.style?.overflow;
    if (globalThis.document?.body?.style) {
      globalThis.document.body.style.overflow = "hidden";
    }

    return () => {
      if (globalThis.document?.body?.style) {
        globalThis.document.body.style.overflow = originalOverflow || "";
      }
    };
  }, [isNavDrawerOpen]);

  const availabilityCalendar = (
    <TemplateAvailabilityCalendar
      model={model}
      variant="panorama"
      templateKey="panorama-landing"
      propertyTitle={model.site.title}
      onSelectTarget={onSelectTarget}
      activeTargetId={activeTargetId}
    />
  );
  const availabilityContent = quotePanelSiteId ? (
    <Suspense fallback={availabilityCalendar}>
      <LazyQuoteAvailabilitySection
        model={model}
        siteId={quotePanelSiteId}
        variant="panorama"
        templateKey="panorama-landing"
        propertyTitle={model.site.title}
        buildRequestHref={quoteContext?.buildRequestHref}
        initialStay={quoteContext?.initialStay}
      />
    </Suspense>
  ) : (
    availabilityCalendar
  );

  const renderPageOpening = () => {
    const SitePropertyFlowPage = SITE_PROPERTY_FLOW_PAGES[sitePropertyPage?.kind];
    if (SitePropertyFlowPage) {
      return (
        <SitePropertyFlowPage
          sitePropertyPage={sitePropertyPage}
          headerTone={eliteHeaderTone}
          model={model}
          viewState={viewState}
          headerRef={heroSectionRef}
        />
      );
    }

    if (sitePropertyPage) {
      return (
        <EliteSitePropertyPage
          sitePropertyPage={sitePropertyPage}
          headerTone={eliteHeaderTone}
          model={model}
          viewState={viewState}
          headerRef={heroSectionRef}
          onShowAllAmenities={() => setShowAmenitiesModal(true)}
          onOpenGalleryBrowser={handleOpenGalleryBrowser}
          canOpenGalleryBrowser={canOpenGalleryBrowser}
        />
      );
    }

    return elitePageKey ? (
      <PanoramaEliteSitePage
        pageKey={elitePageKey}
        pageTitle={pageState.currentPage.navLabel}
        headerTone={eliteHeaderTone}
        model={model}
        viewState={viewState}
        availabilityHref={
          bookingHref ??
          (viewState.showAvailabilityCalendar
            ? `${buildSitePageHref(pageBasePath, MAIN_SITE_PAGE_KEY, pageSearch)}${PANORAMA_AVAILABILITY_ANCHOR}`
            : "")
        }
        headerRef={heroSectionRef}
        onShowAllAmenities={() => setShowAmenitiesModal(true)}
        onOpenGalleryBrowser={handleOpenGalleryBrowser}
        canOpenGalleryBrowser={canOpenGalleryBrowser}
        onSelectTarget={onSelectTarget}
        activeTargetId={activeTargetId}
      />
    ) : null;
  };

  return (
    <>
      <article
        className={`${styles.templateSite} ${styles.templateSitePanorama} ${
          elitePageKey ? "" : styles.panoramaEliteHome
        }`.trim()}>
        {viewState.showTopBar
          ? renderPanoramaTopBar({
              model,
              onSelectTarget,
              activeTargetId,
              isTopBarSolid,
              navItems,
              isNavDrawerOpen,
              onToggleNavDrawer: () => setIsNavDrawerOpen((currentState) => !currentState),
              onCloseNavDrawer: () => setIsNavDrawerOpen(false),
              eliteHeaderTone,
              brandHref: sitePropertyPage?.overviewHref || "",
            })
          : null}
        {showsPageSection("hero") ? (
          renderPanoramaHeroSection({
            model,
            onSelectTarget,
            activeTargetId,
            heroSectionRef,
            showTopBar: viewState.showTopBar,
            showCallToAction: viewState.showCallToAction,
            showTrustCards: viewState.showTrustCards,
            featuredTrustCards: viewState.featuredTrustCards,
          })
        ) : (
          renderPageOpening()
        )}
        {showsPageSection("residence")
          ? renderPanoramaResidenceSection({
              model,
              onSelectTarget,
              activeTargetId,
              residenceCards: viewState.residenceCards,
            })
          : null}
        {viewState.showGallerySection && showsPageSection("gallery")
          ? renderPanoramaGallerySection({
              model,
              gallerySlots: viewState.gallerySlots,
              onSelectTarget,
              activeTargetId,
              onOpenGalleryBrowser: handleOpenGalleryBrowser,
              canOpenGalleryBrowser,
              shouldDeferContent: shouldDeferBelowFoldSections,
            })
          : null}
        {showsPageSection("amenities")
          ? renderPanoramaDetailsSection({
              showAmenitiesPanel: viewState.showAmenitiesPanel,
              amenitiesSection: model.amenitiesSection,
              featuredAmenities: viewState.featuredAmenities,
              allAmenities: viewState.allAmenities,
              amenityIconColor: viewState.amenityIconColor,
              onSelectTarget,
              activeTargetId,
              onShowAllAmenities: () => setShowAmenitiesModal(true),
              shouldDeferContent: shouldDeferBelowFoldSections,
            })
          : null}
        {viewState.showJourneyStops && showsPageSection("journeyStops")
          ? renderPanoramaJourneySection({
              featuredJourneyStops: viewState.featuredJourneyStops,
              onSelectTarget,
              activeTargetId,
              shouldDeferContent: shouldDeferBelowFoldSections,
            })
          : null}
        {viewState.showAvailabilityCalendar && showsPageSection("availability") ? (
          <section
            id={PANORAMA_AVAILABILITY_SECTION_ID}
            aria-label="Availability"
            className={buildPanoramaDeferredSectionClassName(
              styles.panoramaAvailabilityShell,
              shouldDeferBelowFoldSections
            )}
            {...getScrollRevealProps(160)}
          >
            {availabilityContent}
          </section>
        ) : null}

        {viewState.showContactSection && showsPageSection("contact")
          ? renderPanoramaContactSection({
              model,
              onSelectTarget,
              activeTargetId,
              shouldDeferContent: shouldDeferBelowFoldSections,
            })
          : null}
        {elitePageKey ? null : <EliteFooter title={model.site.title} location={resolveEliteLocation(model)} />}
      </article>
      {canScrollAfterPageChange ? (
        <PanoramaAvailabilityScrollAfterPageChange pageKey={currentPageKey || MAIN_SITE_PAGE_KEY} />
      ) : null}

      {isGalleryBrowserOpen ? (
        <Suspense fallback={null}>
          <LazyPhotoBrowserOverlay
            images={Array.isArray(model.media?.galleryImages) ? model.media.galleryImages : []}
            initialIndex={galleryBrowserInitialIndex}
            isOpen={isGalleryBrowserOpen}
            onClose={() => setIsGalleryBrowserOpen(false)}
            showSideZones={true}
            alwaysShowSideZoneArrows={true}
            resolveImageAlt={(index) => `${model.hero.title} gallery image ${index + 1}`}
          />
        </Suspense>
      ) : null}

      {showAmenitiesModal && viewState.allAmenities.length > 0 ? (
        <PanoramaAmenitiesModal
          amenities={viewState.allAmenities}
          amenityIconColor={viewState.amenityIconColor}
          onClose={() => setShowAmenitiesModal(false)}
        />
      ) : null}
    </>
  );
}

PanoramaLandingTemplate.propTypes = {
  model: PropTypes.shape({
    site: sitePropType.isRequired,
    hero: heroPropType.isRequired,
    media: mediaPropType.isRequired,
    calendarSection: calendarSectionPropType,
    residenceSection: residenceSectionPropType,
    stay: PropTypes.shape({
      stats: PropTypes.arrayOf(
        PropTypes.shape({
          id: PropTypes.string.isRequired,
          label: PropTypes.string.isRequired,
          value: PropTypes.string.isRequired,
        })
      ).isRequired,
      nightlyRateLabel: PropTypes.string,
      minimumStayLabel: PropTypes.string,
      checkInLabel: PropTypes.string,
      checkOutLabel: PropTypes.string,
    }).isRequired,
    location: PropTypes.shape({
      label: PropTypes.string,
      narrative: PropTypes.string,
    }).isRequired,
    policies: PropTypes.shape({
      featured: PropTypes.arrayOf(PropTypes.string),
      summary: PropTypes.string,
    }).isRequired,
    callToAction: callToActionPropType.isRequired,
    trustCards: PropTypes.arrayOf(copyItemPropType).isRequired,
    journeyStops: PropTypes.arrayOf(copyItemPropType).isRequired,
    gallery: galleryPropType.isRequired,
    gallerySection: gallerySectionPropType,
    amenities: PropTypes.shape({
      imported: PropTypes.arrayOf(amenityPropType),
      iconColor: PropTypes.string,
      featured: PropTypes.arrayOf(amenityPropType).isRequired,
      all: PropTypes.arrayOf(amenityPropType),
    }).isRequired,
    amenitiesSection: amenitiesSectionPropType,
    availability: availabilityPropType.isRequired,
    visibility: visibilityPropType.isRequired,
    host: hostPropType.isRequired,
    contactSection: contactSectionPropType.isRequired,
    sitePages: sitePagesPropType,
  }).isRequired,
  ...templateInteractionPropTypes,
  quoteContext: quoteContextPropType,
  activePageKey: PropTypes.string,
  pageBasePath: PropTypes.string,
  pageSearch: PropTypes.string,
  currentPageHref: PropTypes.string,
  sitePropertyPage: sitePropertyPagePropType,
  bookingHref: PropTypes.string,
};
