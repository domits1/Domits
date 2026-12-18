import React from "react";
import PropTypes from "prop-types";
import domitsLogo from "../../../../images/domits-logo.svg";
import DomitsChannelCard from "./DomitsChannelCard";
import { useWebsiteCheck } from "../hooks/useWebsiteCheck";
import { describeDirectBookingsCard, describeDomitsOtaCard } from "../utils/domitsChannels";
import { useDistributionTexts } from "../hooks/useDistributionTexts";

// A globe, like the Website item in the dashboard menu. Decorative: the card name says what it is.
function GlobeIcon() {
  return (
    <svg className="chdist-platform__logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" strokeWidth="2" />
      <ellipse cx="16" cy="16" rx="4.5" ry="10" fill="none" stroke="currentColor" strokeWidth="2" />
      <line x1="6" y1="16" x2="26" y2="16" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

// The two Domits cards that come first in the tile grid (#4322): bookable on domits.com, and the host's own
// direct booking website. Both are about the selected listing.
function DomitsChannelCards({ listing }) {
  const websiteCheck = useWebsiteCheck(listing.propertyId);
  const texts = useDistributionTexts();

  return (
    <>
      <DomitsChannelCard
        name={texts.domits.otaName}
        icon={<img className="chdist-platform__logo" src={domitsLogo} alt="" />}
        state={describeDomitsOtaCard(listing, texts)}
      />
      <DomitsChannelCard
        name={texts.domits.directName}
        icon={<GlobeIcon />}
        state={describeDirectBookingsCard(websiteCheck, texts)}
      />
    </>
  );
}

DomitsChannelCards.propTypes = {
  listing: PropTypes.shape({
    propertyId: PropTypes.string.isRequired,
    distribution: PropTypes.shape({ missing: PropTypes.arrayOf(PropTypes.string) }),
  }).isRequired,
};

export default DomitsChannelCards;
