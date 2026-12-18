import { fetchWebsiteSiteByPropertyId } from "../../website/services/websiteSiteService";
import { WEBSITE_CHECK } from "../utils/domitsChannels";
import { PROPERTY_REQUEST_STATE, usePropertyScopedRequest } from "./usePropertyScopedRequest";

// Whether the selected listing has a published direct booking website, for the Domits Direct Bookings card (#4322).
// The Website feature answers null when the listing has no website at all.
const ERROR_MESSAGE = "Failed to check the direct booking website for the Distribution tab:";

const isPublished = (siteSummary) => siteSummary?.site?.status === "PUBLISHED";

const CHECK_BY_LOAD_STATE = {
  [PROPERTY_REQUEST_STATE.IDLE]: WEBSITE_CHECK.CHECKING,
  [PROPERTY_REQUEST_STATE.LOADING]: WEBSITE_CHECK.CHECKING,
  [PROPERTY_REQUEST_STATE.UNAVAILABLE]: WEBSITE_CHECK.FAILED,
  [PROPERTY_REQUEST_STATE.ERROR]: WEBSITE_CHECK.FAILED,
};

export function useWebsiteCheck(propertyId) {
  const { data: published, loadState } = usePropertyScopedRequest({
    propertyId,
    request: fetchWebsiteSiteByPropertyId,
    select: isPublished,
    errorMessage: ERROR_MESSAGE,
  });
  if (loadState === PROPERTY_REQUEST_STATE.LOADED) return published ? WEBSITE_CHECK.LIVE : WEBSITE_CHECK.NOT_LIVE;
  return CHECK_BY_LOAD_STATE[loadState] ?? WEBSITE_CHECK.FAILED;
}
