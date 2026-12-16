import React, { useState } from "react";
import PropTypes from "prop-types";
import styles from "./WebsiteBuilderPage.module.scss";
import stepStyles from "./WebsiteBuilderPropertiesStep.module.scss";
import { MAX_OTHER_SITE_PROPERTIES, isLiveListing } from "./websiteBuilderSiteProperties";
import {
  MIN_LISTINGS_FOR_SEARCH,
  NO_LISTING_MATCH_MESSAGE,
  matchesListingSearch,
} from "./editor/websiteEditorSiteProperties";

const listingPropType = PropTypes.shape({ value: PropTypes.string.isRequired, title: PropTypes.string });

export default function WebsiteBuilderPropertiesStep({ mainListing, sitePropertiesChoice, isCreating, onCreate }) {
  const { chosenListings, otherListings, canAddMore, problem, addListing, removeListing, moveListing } =
    sitePropertiesChoice;
  const [query, setQuery] = useState("");
  const hasSearch = 1 + chosenListings.length + otherListings.length > MIN_LISTINGS_FOR_SEARCH;
  const isShown = ({ title }) => !hasSearch || matchesListingSearch(title, query);
  const shownChosen = chosenListings.filter(isShown);
  const shownOthers = otherListings.filter(isShown);

  return (
    <section className={styles.builderStepSection} aria-labelledby="website-builder-properties-title">
      <div className={styles.stepHeader}>
        <p className={styles.stepEyebrow}>Step 3</p>
        <h2 id="website-builder-properties-title">Choose your properties</h2>
        <p>
          Your main property stays first. Add up to {MAX_OTHER_SITE_PROPERTIES} more of your live listings, each with
          its own page. You can change them later in the editor.
        </p>
      </div>

      {hasSearch ? (
        <label className={stepStyles.searchField}>
          <span>Find a listing</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      ) : null}
      {shownChosen.length + shownOthers.length > 0 ? null : (
        <p className={styles.previewHelperText}>{NO_LISTING_MATCH_MESSAGE}</p>
      )}

      <ol className={stepStyles.propertyList} aria-label="Properties on your website">
        <li className={stepStyles.propertyRow}>
          <span className={stepStyles.propertyTitle}>{mainListing.title}</span>
          <span className={stepStyles.mainTag}>Main property</span>
        </li>
        {shownChosen.map((listing) => (
          <li key={listing.value} className={stepStyles.propertyRow}>
            <span className={stepStyles.propertyTitle}>{listing.title}</span>
            <span className={stepStyles.propertyActions}>
              {query.trim() ? null : (
                <>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    aria-label={`Move ${listing.title} up`}
                    disabled={isCreating || listing.value === chosenListings[0].value}
                    onClick={() => moveListing(listing.value, -1)}>
                    Up
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    aria-label={`Move ${listing.title} down`}
                    disabled={isCreating || listing.value === chosenListings.at(-1).value}
                    onClick={() => moveListing(listing.value, 1)}>
                    Down
                  </button>
                </>
              )}
              <button
                type="button"
                className={styles.secondaryButton}
                aria-label={`Remove ${listing.title}`}
                disabled={isCreating}
                onClick={() => removeListing(listing.value)}>
                Remove
              </button>
            </span>
          </li>
        ))}
      </ol>

      {shownOthers.length > 0 ? (
        <ul className={stepStyles.propertyList} aria-label="Your other listings">
          {shownOthers.map((listing) => (
            <li key={listing.value} className={stepStyles.propertyRow}>
              <span className={stepStyles.propertyTitle}>
                {listing.title}
                {isLiveListing(listing) ? null : <span className={stepStyles.propertyNote}> Not live on Domits</span>}
              </span>
              <button
                type="button"
                className={styles.secondaryButton}
                aria-label={`Add ${listing.title}`}
                disabled={isCreating || !listing.canAdd}
                onClick={() => addListing(listing.value)}>
                Add
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {canAddMore ? null : (
        <p className={styles.previewHelperText}>
          A website can show at most {MAX_OTHER_SITE_PROPERTIES + 1} properties.
        </p>
      )}
      {problem ? (
        <p className={styles.previewPersistErrorText} role="alert">
          {problem}
        </p>
      ) : null}

      <div className={styles.buttonRow}>
        <button type="button" className={styles.primaryButton} onClick={onCreate} disabled={isCreating}>
          {isCreating ? "Building preview..." : "Build my website"}
        </button>
      </div>
    </section>
  );
}

WebsiteBuilderPropertiesStep.propTypes = {
  mainListing: listingPropType.isRequired,
  sitePropertiesChoice: PropTypes.shape({
    chosenListings: PropTypes.arrayOf(listingPropType).isRequired,
    otherListings: PropTypes.arrayOf(listingPropType).isRequired,
    canAddMore: PropTypes.bool.isRequired,
    problem: PropTypes.string.isRequired,
    addListing: PropTypes.func.isRequired,
    removeListing: PropTypes.func.isRequired,
    moveListing: PropTypes.func.isRequired,
  }).isRequired,
  isCreating: PropTypes.bool.isRequired,
  onCreate: PropTypes.func.isRequired,
};
