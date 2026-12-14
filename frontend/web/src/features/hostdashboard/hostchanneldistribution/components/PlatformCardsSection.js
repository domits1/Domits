import React, { useEffect, useState } from "react";
import { HOST_DISTRIBUTION_STATE, useHostDistribution } from "../hooks/useHostDistribution";
import {
  DISTRIBUTION_STATUS,
  LISTING_VIEW,
  PLATFORMS,
  describeListingView,
  describeMissingItems,
  describePlatformCard,
} from "../utils/distributionStates";
import { useConnectFlow } from "../hooks/useConnectFlow";
import { DISCONNECT_STEP, useDisconnectFlow } from "../hooks/useDisconnectFlow";
import { DISCONNECT_AVAILABLE } from "../services/hostDistributionApi";
import PlatformCard from "./PlatformCard";
import ConnectFlowLayer from "./ConnectFlowLayer";
import DisconnectFlowLayer from "./DisconnectFlowLayer";
import { describeListingTitle } from "../utils/listingTitle";
import { NotReadyNotice, SettingUpNotice } from "./DistributionNotices";
import RefreshIcon from "./RefreshIcon";

const LOADING_MESSAGE = "Loading your listings…";
const NO_LISTINGS_MESSAGE = "You have no listings yet.";
const LOAD_ERROR_MESSAGE = "We couldn't load your listings.";
const REFRESHING_MESSAGE = "Refreshing…";
const REFRESH_ERROR_MESSAGE = "We couldn't refresh your connections.";
const STARTABLE_STATUSES = [DISTRIBUTION_STATUS.READY, DISTRIBUTION_STATUS.NOT_ENABLED];

function PlatformCardsSection() {
  const { listings, loadState, reload, rereadListings, refresh, refreshingPropertyId, refreshFailedPropertyId } =
    useHostDistribution();
  const [pickedPropertyId, setPickedPropertyId] = useState("");
  const connectFlow = useConnectFlow({ refresh, rereadListings });
  const disconnectFlow = useDisconnectFlow({ refresh });
  const { isActive: flowActive, propertyId: flowPropertyId, reset: resetFlow } = connectFlow;
  const { isActive: disconnectActive, propertyId: disconnectPropertyId, reset: resetDisconnect } = disconnectFlow;
  const hasListing = (propertyId) => listings.some((listing) => listing.propertyId === propertyId);
  const flowListingGone = flowActive && !hasListing(flowPropertyId);
  const disconnectListingGone = disconnectActive && !hasListing(disconnectPropertyId);

  useEffect(() => {
    if (loadState !== HOST_DISTRIBUTION_STATE.LOADED || flowListingGone) resetFlow();
  }, [loadState, flowListingGone, resetFlow]);
  useEffect(() => {
    if (loadState !== HOST_DISTRIBUTION_STATE.LOADED || disconnectListingGone) resetDisconnect();
  }, [loadState, disconnectListingGone, resetDisconnect]);

  // Opens on the first listing the host can act on, so a draft listed first does not greet them with a
  // blocked screen. Pinned once chosen: a listing that is being turned on stops counting as ready, and
  // the screen must not jump to another listing in the middle of connecting.
  const openingPropertyId = (
    listings.find((listing) => describeListingView(listing) === LISTING_VIEW.CARDS) ?? listings[0]
  )?.propertyId;
  useEffect(() => {
    if (!pickedPropertyId && openingPropertyId) setPickedPropertyId(openingPropertyId);
  }, [pickedPropertyId, openingPropertyId]);

  if (loadState === HOST_DISTRIBUTION_STATE.LOADING) {
    return <output className="host-chdist__empty-text">{LOADING_MESSAGE}</output>;
  }

  if (loadState === HOST_DISTRIBUTION_STATE.ERROR) {
    return (
      <div className="host-chdist__error" role="alert">
        <p className="host-chdist__error-text">{LOAD_ERROR_MESSAGE}</p>
        <button type="button" className="chdist-btn chdist-btn--primary" onClick={reload}>
          Retry
        </button>
      </div>
    );
  }

  if (listings.length === 0) {
    return <output className="host-chdist__empty-text">{NO_LISTINGS_MESSAGE}</output>;
  }

  // Before the pin above lands, and when the picked listing disappears, fall back to the opening choice.
  const selected =
    listings.find((listing) => listing.propertyId === pickedPropertyId) ??
    listings.find((listing) => listing.propertyId === openingPropertyId);
  const setupUnconfirmed = connectFlow.unconfirmedSetupPropertyId === selected.propertyId;
  const baseView = describeListingView(selected);
  const listingView = setupUnconfirmed && baseView === LISTING_VIEW.CARDS ? LISTING_VIEW.SETTING_UP : baseView;
  const isRefreshing = refreshingPropertyId === selected.propertyId;

  const flowBusy = connectFlow.isActive || disconnectFlow.isActive;
  const canToggle = STARTABLE_STATUSES.includes(selected.distribution?.status) && !flowBusy;
  const channelOf = (otaCode) => selected.channels?.find((candidate) => candidate.otaCode === otaCode);
  const handleToggle = ({ otaCode, turnOn }) => {
    const platform = PLATFORMS.find((candidate) => candidate.otaCode === otaCode);
    if (turnOn) {
      disconnectFlow.clearError();
      connectFlow.start({ platform, listing: selected });
      return;
    }
    const channel = channelOf(otaCode);
    if (!channel) return;
    connectFlow.clearError();
    disconnectFlow.start({ platform, propertyId: selected.propertyId, channel });
  };
  const isTurningOff = (otaCode) =>
    disconnectFlow.step === DISCONNECT_STEP.DISCONNECTING && disconnectFlow.platform?.otaCode === otaCode;

  const showPicker = listings.length > 1;
  const showCards = listingView === LISTING_VIEW.CARDS;

  return (
    <div className="chdist-card-list">
      {(showPicker || showCards) && (
        <div className="host-chdist__toolbar">
          {showPicker && (
            <label className="host-chdist__picker">
              <span className="host-chdist__picker-label">Property</span>
              <select
                className="host-chdist__picker-select"
                value={selected.propertyId}
                disabled={flowBusy}
                onChange={(event) => setPickedPropertyId(event.target.value)}>
                {listings.map((listing) => (
                  <option key={listing.propertyId} value={listing.propertyId}>
                    {describeListingTitle(listing)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {showCards && (
            <span className="host-chdist__refresh">
              <button
                type="button"
                className="chdist-btn chdist-btn--secondary host-chdist__refresh-btn"
                disabled={isRefreshing || flowBusy}
                onClick={() => refresh(selected.propertyId)}>
                {isRefreshing ? <output>{REFRESHING_MESSAGE}</output> : "Refresh"}
                <RefreshIcon turning={isRefreshing} />
              </button>
            </span>
          )}
        </div>
      )}

      {/* Right under the toolbar, where the host clicked Refresh. */}
      {showCards && refreshFailedPropertyId === selected.propertyId && (
        <p className="host-chdist__error-text" role="alert">
          {REFRESH_ERROR_MESSAGE}
        </p>
      )}

      {listingView === LISTING_VIEW.NOT_READY && (
        <NotReadyNotice items={describeMissingItems(selected.distribution?.missing, selected.propertyId)} />
      )}

      {listingView === LISTING_VIEW.SETTING_UP && (
        <SettingUpNotice onRetry={() => connectFlow.retry({ listing: selected })} busy={connectFlow.isActive} />
      )}

      {showCards && (
        <>
          <div className="chdist-tile-grid">
            {PLATFORMS.map((platform) => (
              <PlatformCard
                key={platform.otaCode}
                platform={platform}
                state={describePlatformCard(selected, platform.otaCode, { turningOff: isTurningOff(platform.otaCode) })}
                onToggle={canToggle ? handleToggle : undefined}
                turnOffEnabled={DISCONNECT_AVAILABLE && Boolean(channelOf(platform.otaCode)?.channexChannelId)}
              />
            ))}
          </div>
          <div className="chdist-card">
            <div className="chdist-card__row">
              <h3 className="chdist-card__name">Sync status</h3>
              <span className="chdist-badge chdist-badge--pending">Coming soon</span>
            </div>
            <p className="chdist-card__description">See when your calendar was last updated on each platform.</p>
          </div>
        </>
      )}

      <DisconnectFlowLayer disconnectFlow={disconnectFlow} />
      <ConnectFlowLayer
        connectFlow={connectFlow}
        listingId={selected.propertyId}
        showEnabling={listingView !== LISTING_VIEW.SETTING_UP}
      />
    </div>
  );
}

export default PlatformCardsSection;
