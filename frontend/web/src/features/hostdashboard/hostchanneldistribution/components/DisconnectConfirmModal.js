import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import ChannexModalShell from "./ChannexModalShell";
import { describeDisconnectConfirm } from "../utils/disconnectConfirm";

function DisconnectConfirmModal({ platform, upcomingBookingCount, onConfirm, onClose }) {
  const titleId = useId();
  const [checked, setChecked] = useState(false);
  const { title, lines, requiredCheckbox } = describeDisconnectConfirm({
    otaCode: platform.otaCode,
    upcomingBookingCount,
  });
  const blockedByCheckbox = requiredCheckbox !== null && !checked;

  return (
    <ChannexModalShell titleId={titleId} title={title} onClose={onClose}>
      {lines.map((line) => (
        <p key={line} className="chdist-modal__note">
          {line}
        </p>
      ))}
      {requiredCheckbox && (
        <label className="chdist-checklist__item">
          <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
          <span>{requiredCheckbox}</span>
        </label>
      )}
      <div className="chdist-modal__actions">
        <button type="button" className="chdist-btn chdist-btn--secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="chdist-btn chdist-btn--danger"
          disabled={blockedByCheckbox}
          onClick={onConfirm}>
          Turn off
        </button>
      </div>
    </ChannexModalShell>
  );
}

DisconnectConfirmModal.propTypes = {
  platform: PropTypes.shape({
    otaCode: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
  }).isRequired,
  upcomingBookingCount: PropTypes.number,
  onConfirm: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default DisconnectConfirmModal;
