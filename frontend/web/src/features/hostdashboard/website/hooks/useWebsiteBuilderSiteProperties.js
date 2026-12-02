import { useEffect, useState } from "react";
import { fetchHostPropertySelectOptions } from "../../services/hostTaskPropertyService";
import { upsertWebsiteDraft } from "../services/websiteDraftService";
import { applySitePropertiesEdit, explainSitePropertiesSaveError } from "../editor/websiteEditorSiteProperties";
import {
  MAX_OTHER_SITE_PROPERTIES,
  buildSitePropertyEntries,
  isLiveListing,
  listListingsNoLongerLive,
} from "../websiteBuilderSiteProperties";

export const SITE_PROPERTIES_CHECK_FAILED_MESSAGE = "We could not check your listings. Try again in a moment.";

const moveId = (ids, propertyId, offset) => {
  const nextIds = [...ids];
  const fromIndex = nextIds.indexOf(propertyId);
  nextIds.splice(fromIndex + offset, 0, ...nextIds.splice(fromIndex, 1));
  return nextIds;
};

export const useWebsiteBuilderSiteProperties = ({ mainPropertyId, listings }) => {
  const [chosenIds, setChosenIds] = useState([]);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    setChosenIds([]);
    setProblem("");
  }, [mainPropertyId]);

  const listingsById = new Map(listings.map((listing) => [String(listing.value), listing]));
  const chosenListings = chosenIds.map((propertyId) => listingsById.get(propertyId)).filter(Boolean);
  const canAddMore = chosenIds.length < MAX_OTHER_SITE_PROPERTIES;
  const canAddTo = (ids, propertyId) =>
    ids.length < MAX_OTHER_SITE_PROPERTIES &&
    propertyId !== mainPropertyId &&
    !ids.includes(propertyId) &&
    isLiveListing(listingsById.get(propertyId));
  const change = (update) => {
    setProblem("");
    setChosenIds(update);
  };

  const checkStillLive = async () => {
    if (chosenIds.length === 0) {
      return true;
    }
    let freshListings;
    try {
      freshListings = await fetchHostPropertySelectOptions();
    } catch {
      setProblem(SITE_PROPERTIES_CHECK_FAILED_MESSAGE);
      return false;
    }
    const goneIds = listListingsNoLongerLive(chosenIds, freshListings);
    if (goneIds.length > 0) {
      const titles = goneIds.map((propertyId) => listingsById.get(propertyId)?.title).join(", ");
      setProblem(
        `Not live on Domits anymore: ${titles}. Remove ${goneIds.length === 1 ? "it" : "them"} to create your website.`
      );
      return false;
    }
    return true;
  };

  const saveList = (draft) => {
    const mainListing = listingsById.get(mainPropertyId) ?? { value: mainPropertyId, title: "" };
    return upsertWebsiteDraft({
      propertyId: draft.propertyId,
      templateKey: draft.templateKey,
      status: draft.status || "DRAFT",
      contentOverrides: applySitePropertiesEdit(
        draft.contentOverrides || {},
        buildSitePropertyEntries([mainListing, ...chosenListings])
      ),
      themeOverrides: draft.themeOverrides || {},
    }).catch((error) => {
      throw explainSitePropertiesSaveError(error);
    });
  };

  return {
    chosenListings,
    otherListings: listings
      .filter((listing) => String(listing.value) !== mainPropertyId && !chosenIds.includes(String(listing.value)))
      .map((listing) => ({ ...listing, canAdd: canAddTo(chosenIds, String(listing.value)) })),
    canAddMore,
    hasChosen: chosenIds.length > 0,
    problem,
    addListing: (propertyId) => change((ids) => (canAddTo(ids, propertyId) ? [...ids, propertyId] : ids)),
    removeListing: (propertyId) => change((ids) => ids.filter((other) => other !== propertyId)),
    moveListing: (propertyId, offset) => change((ids) => moveId(ids, propertyId, offset)),
    checkStillLive,
    saveList,
  };
};
