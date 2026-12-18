import React, { useId, useState } from "react";
import PropTypes from "prop-types";
import ChannexModalShell from "./ChannexModalShell";
import { describeConnectChecklist, describeConnectNote } from "../utils/connectChecklist";
import { PLATFORM_LOGOS } from "../utils/platformLogos";
import { connectGuidePath } from "../utils/connectGuides";
import { useDistributionTexts } from "../hooks/useDistributionTexts";
import { fillIn } from "../utils/distributionTexts";

// First step of connecting an OTA. Nothing is requested from here: Continue only tells the caller
// that every line was confirmed, so a host who backs out has changed nothing.
function ConnectChecklistModal({ platform, onContinue, onClose }) {
  const titleId = useId();
  const texts = useDistributionTexts();
  const lines = describeConnectChecklist(platform.otaCode, texts);
  const connectNote = describeConnectNote(platform.otaCode, texts);
  const guidePath = connectGuidePath(platform.otaCode);
  // Ticked line indexes. Lines are static for the life of the modal, so the index is a stable key.
  const [ticked, setTicked] = useState(() => new Set());
  const allTicked = ticked.size === lines.length;

  const toggle = (index) =>
    setTicked((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  // Decorative: the title next to it already names the platform.
  const logo = <img className="chdist-modal__logo" src={PLATFORM_LOGOS[platform.otaCode]} alt="" />;

  return (
    <ChannexModalShell titleId={titleId} title={fillIn(texts.connect.title, { platform: platform.name })} onClose={onClose} icon={logo}>
      <p className="chdist-modal__subtitle">{fillIn(texts.connect.mustExist, { platform: platform.name })}</p>
      <ul className="chdist-checklist">
        {lines.map((line, index) => (
          <li key={line} className="chdist-checklist__row">
            <label className="chdist-checklist__item">
              <input type="checkbox" checked={ticked.has(index)} onChange={() => toggle(index)} />
              <span>{line}</span>
            </label>
          </li>
        ))}
      </ul>
      {/* Outside the labels, so a click opens the guide (new tab) and never ticks a box. */}
      {guidePath && (
        <a className="chdist-modal__guide-link" href={guidePath} target="_blank" rel="noopener noreferrer">
          {texts.connect.guideLink}
        </a>
      )}
      {connectNote && <p className="chdist-modal__note">{connectNote}</p>}
      <div className="chdist-modal__actions">
        <button type="button" className="chdist-btn chdist-btn--secondary" onClick={onClose}>
          {texts.connect.cancel}
        </button>
        <button type="button" className="chdist-btn chdist-btn--primary" disabled={!allTicked} onClick={onContinue}>
          {texts.connect.continue}
        </button>
      </div>
    </ChannexModalShell>
  );
}

ConnectChecklistModal.propTypes = {
  platform: PropTypes.shape({
    otaCode: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
  }).isRequired,
  onContinue: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

export default ConnectChecklistModal;
