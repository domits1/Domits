import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import ChannexModalShell from "./ChannexModalShell";
import { describeDisconnectConfirm } from "../utils/disconnectConfirm";
import { useDistributionTexts } from "../hooks/useDistributionTexts";

function DisconnectConfirmModal({ platform, upcomingBookingCount, label, attentionReason, onConfirm, onClose }) {
  const titleId = useId();
  const [checked, setChecked] = useState(false);
  const texts = useDistributionTexts();
  const { title, lines, requiredCheckbox, confirmLabel } = describeDisconnectConfirm(
    { otaCode: platform.otaCode, upcomingBookingCount, label, attentionReason },
    texts
  );
  const blockedByCheckbox = requiredCheckbox !== null && !checked;

  // Decorative: the title already asks the question; the icon only marks it as a warning.
  const warningIcon = (
    <span className="chdist-modal__warning-icon" aria-hidden="true">
      !
    </span>
  );

  return (
    <ChannexModalShell titleId={titleId} title={title} onClose={onClose} icon={warningIcon}>
      {lines.map((line) => (
        <p key={line} className="chdist-modal__text">
          {line}
        </p>
      ))}
      {requiredCheckbox && (
        <div className="chdist-checklist chdist-checklist__row">
          <label className="chdist-checklist__item">
            <input type="checkbox" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
            <span>{requiredCheckbox}</span>
          </label>
        </div>
      )}
      <div className="chdist-modal__actions">
        <button type="button" className="chdist-btn chdist-btn--secondary" onClick={onClose}>
          {texts.disconnect.cancel}
        </button>
        <button
          type="button"
          className="chdist-btn chdist-btn--danger"
          disabled={blockedByCheckbox}
          onClick={onConfirm}>
          {confirmLabel}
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
  label: PropTypes.string,
  attentionReason: PropTypes.string,
  onConfirm: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default DisconnectConfirmModal;
