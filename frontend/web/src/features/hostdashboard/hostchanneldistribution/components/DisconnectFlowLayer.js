import React from "react";
import PropTypes from "prop-types";
import { DISCONNECT_STEP } from "../hooks/useDisconnectFlow";
import DisconnectConfirmModal from "./DisconnectConfirmModal";
import { useDistributionTexts } from "../hooks/useDistributionTexts";
import { fillIn } from "../utils/distributionTexts";

function DisconnectFlowLayer({ disconnectFlow }) {
  const { step, platform, channel, errorMessage } = disconnectFlow;
  const texts = useDistributionTexts();

  return (
    <>
      {errorMessage && (
        <p className="host-chdist__error-text" role="alert">
          {errorMessage}
        </p>
      )}
      {step === DISCONNECT_STEP.DISCONNECTING && (
        <output className="host-chdist__empty-text">{fillIn(texts.disconnect.turningOff, { platform: platform.name })}</output>
      )}
      {step === DISCONNECT_STEP.CONFIRM && (
        <DisconnectConfirmModal
          platform={platform}
          upcomingBookingCount={channel.upcomingBookingCount}
          label={channel.label}
          attentionReason={channel.attentionReason}
          onConfirm={disconnectFlow.confirm}
          onClose={disconnectFlow.cancel}
        />
      )}
    </>
  );
}

DisconnectFlowLayer.propTypes = {
  disconnectFlow: PropTypes.shape({
    step: PropTypes.string.isRequired,
    errorMessage: PropTypes.string.isRequired,
    platform: PropTypes.shape({ otaCode: PropTypes.string, name: PropTypes.string }),
    channel: PropTypes.shape({
      upcomingBookingCount: PropTypes.number,
      label: PropTypes.string,
      attentionReason: PropTypes.string,
    }),
    confirm: PropTypes.func.isRequired,
    cancel: PropTypes.func.isRequired,
  }).isRequired,
};

export default DisconnectFlowLayer;
