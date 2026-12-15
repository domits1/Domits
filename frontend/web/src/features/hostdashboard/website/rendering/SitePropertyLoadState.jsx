import React from "react";
import PropTypes from "prop-types";
import { WebsitePreviewSkeleton } from "./WebsitePreviewSkeleton";
import { SITE_PROPERTY_SNAPSHOT_STATES } from "./useSitePropertySnapshot";
import { SITE_PROPERTY_UNAVAILABLE_MESSAGE } from "../services/websitePublicSiteService";
import styles from "../WebsitePublicPreviewPage.module.scss";

export default function SitePropertyLoadState({ state, siteTitle = "", overviewHref, skeletonViewport, onRetry }) {
  if (state === SITE_PROPERTY_SNAPSHOT_STATES.loading) {
    return (
      <main className={styles.publicPreviewPage}>
        <div className={styles.publicPreviewCanvas}>
          <output aria-label="Loading this property">
            <WebsitePreviewSkeleton viewport={skeletonViewport} />
          </output>
        </div>
      </main>
    );
  }

  const isUnavailable = state === SITE_PROPERTY_SNAPSHOT_STATES.unavailable;
  return (
    <main className={styles.publicPreviewStatePage}>
      <section className={`${styles.publicPreviewStateCard} ${styles.publicPreviewErrorCard}`.trim()}>
        <p className={styles.publicPreviewEyebrow}>{siteTitle}</p>
        <h1>{isUnavailable ? SITE_PROPERTY_UNAVAILABLE_MESSAGE : "We could not load this property."}</h1>
        <p>{isUnavailable ? "It is no longer on this website." : "Check your connection and try again."}</p>
        <div className={styles.publicPreviewActionRow}>
          {isUnavailable ? (
            <a className={styles.publicPreviewActionButton} href={overviewHref}>
              See our other properties
            </a>
          ) : (
            <button type="button" className={styles.publicPreviewActionButton} onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

SitePropertyLoadState.propTypes = {
  state: PropTypes.oneOf(Object.values(SITE_PROPERTY_SNAPSHOT_STATES)).isRequired,
  siteTitle: PropTypes.string,
  overviewHref: PropTypes.string.isRequired,
  skeletonViewport: PropTypes.string,
  onRetry: PropTypes.func.isRequired,
};
