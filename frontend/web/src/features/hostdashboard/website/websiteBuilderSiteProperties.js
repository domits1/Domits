import { MAX_SITE_PROPERTIES, suggestSitePropertySlug } from "./editor/websiteEditorSiteProperties";

export const MAX_OTHER_SITE_PROPERTIES = MAX_SITE_PROPERTIES - 1;

export const isLiveListing = (listing) => listing?.status === "ACTIVE";

export const buildSitePropertyEntries = (listings) =>
  listings.reduce(
    (entries, listing) => [
      ...entries,
      {
        propertyId: String(listing.value),
        slug: suggestSitePropertySlug(
          listing.title,
          entries.map(({ slug }) => slug)
        ),
      },
    ],
    []
  );

export const listListingsNoLongerLive = (propertyIds, listings) => {
  const listingsById = new Map(
    (Array.isArray(listings) ? listings : []).map((listing) => [String(listing.value), listing])
  );
  return propertyIds.filter((propertyId) => !isLiveListing(listingsById.get(propertyId)));
};
