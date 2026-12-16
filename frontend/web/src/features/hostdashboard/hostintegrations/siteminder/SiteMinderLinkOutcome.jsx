import React from "react";
import PropTypes from "prop-types";

const outcomeText = ({ errorCode, fullSyncQueued }, texts) => {
  if (errorCode) return texts.errors[errorCode] || texts.errors.general;
  return fullSyncQueued ? texts.linkedQueued : texts.linkedLater;
};

export default function SiteMinderLinkOutcome({ outcome, texts, showRoom = false }) {
  return (
    <p
      className={outcome.errorCode ? "host-integrations-error" : "siteminder-success"}
      role={outcome.errorCode ? "alert" : "status"}>
      {showRoom && `${outcome.roomName}: `}
      {outcomeText(outcome, texts)}
    </p>
  );
}

SiteMinderLinkOutcome.propTypes = {
  outcome: PropTypes.shape({
    roomName: PropTypes.string,
    errorCode: PropTypes.string,
    fullSyncQueued: PropTypes.bool,
  }).isRequired,
  texts: PropTypes.object.isRequired,
  showRoom: PropTypes.bool,
};
