import React from "react";
import PropTypes from "prop-types";
import { CONNECT_STEP } from "../hooks/useConnectFlow";
import ConnectChecklistModal from "./ConnectChecklistModal";
import TimezoneModal from "./TimezoneModal";
import ChannexIframeModal from "./ChannexIframeModal";
import { useDistributionTexts } from "../hooks/useDistributionTexts";

function ConnectFlowLayer({ connectFlow, listingId, showError = true, showEnabling = true }) {
  const texts = useDistributionTexts();
  const errorBelongsHere = connectFlow.errorPropertyId === listingId;
  return (
    <>
      {showError && errorBelongsHere && connectFlow.errorMessage && (
        <p className="host-chdist__error-text" role="alert">
          {connectFlow.errorMessage}
        </p>
      )}
      {showEnabling && connectFlow.step === CONNECT_STEP.ENABLING && (
        <output className="host-chdist__empty-text">{texts.page.settingUp}</output>
      )}
      {connectFlow.step === CONNECT_STEP.CONNECTING && (
        <output className="host-chdist__empty-text">{texts.connect.connecting}</output>
      )}
      {connectFlow.step === CONNECT_STEP.CHECKLIST && (
        <ConnectChecklistModal
          platform={connectFlow.platform}
          onContinue={connectFlow.continueFromChecklist}
          onClose={connectFlow.cancel}
        />
      )}
      {connectFlow.step === CONNECT_STEP.TIMEZONE && (
        <TimezoneModal
          options={connectFlow.listing.distribution.timezone.options}
          onContinue={connectFlow.continueFromTimezone}
          onClose={connectFlow.cancel}
        />
      )}
      {connectFlow.step === CONNECT_STEP.IFRAME && (
        <ChannexIframeModal platform={connectFlow.platform} url={connectFlow.url} onClose={connectFlow.closeIframe} />
      )}
    </>
  );
}

ConnectFlowLayer.propTypes = {
  connectFlow: PropTypes.shape({
    step: PropTypes.string.isRequired,
    errorMessage: PropTypes.string.isRequired,
    errorPropertyId: PropTypes.string,
    platform: PropTypes.object,
    listing: PropTypes.object,
    url: PropTypes.string,
    cancel: PropTypes.func.isRequired,
    continueFromChecklist: PropTypes.func.isRequired,
    continueFromTimezone: PropTypes.func.isRequired,
    closeIframe: PropTypes.func.isRequired,
  }).isRequired,
  listingId: PropTypes.string.isRequired,
  showError: PropTypes.bool,
  showEnabling: PropTypes.bool,
};

export default ConnectFlowLayer;
