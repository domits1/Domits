import React, { useId } from "react";
import PropTypes from "prop-types";
import ChannexModalShell from "./ChannexModalShell";
import { isChannexUrl } from "../utils/channexUrl";
import { connectGuidePath } from "../utils/connectGuides";
import { useDistributionTexts } from "../hooks/useDistributionTexts";
import { fillIn } from "../utils/distributionTexts";

// The popup permissions are there because an OTA login may open its own window. Top navigation is
// deliberately absent, so the embedded page cannot send this page somewhere else.
const IFRAME_SANDBOX = "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox";

// The host connects the OTA in Channex's own screen. Every way out calls onClose, so the caller can
// read the channels again whether or not Channex reported that the host finished. The host can always
// leave: this modal never blocks closing. Escape only works while focus is outside the frame, because
// keys typed inside a cross-origin frame never reach this page; the X and Done buttons cover that.
function ChannexIframeModal({ platform, url, onClose }) {
  const titleId = useId();
  const texts = useDistributionTexts();
  const title = fillIn(texts.connect.screenTitle, { platform: platform.name });
  const canEmbed = isChannexUrl(url);
  const guidePath = connectGuidePath(platform.otaCode, { section: "in-domits" });

  return (
    <ChannexModalShell titleId={titleId} title={title} onClose={onClose} wide>
      {canEmbed ? (
        <>
          {/* A new tab, so the host can follow the guide without closing this screen. */}
          {guidePath && (
            <a className="chdist-modal__guide-link" href={guidePath} target="_blank" rel="noopener noreferrer">
              {texts.connect.screenGuideLink}
            </a>
          )}
          <iframe className="chdist-iframe" title={title} src={url} sandbox={IFRAME_SANDBOX} />
          <p className="chdist-modal__note">{fillIn(texts.connect.screenNote, { platform: platform.name })}</p>
        </>
      ) : (
        <p className="chdist-modal__error">{texts.connect.screenOpenError}</p>
      )}
      <div className="chdist-modal__actions">
        <button type="button" className="chdist-btn chdist-btn--primary" onClick={onClose}>
          {texts.connect.done}
        </button>
      </div>
    </ChannexModalShell>
  );
}

ChannexIframeModal.propTypes = {
  platform: PropTypes.shape({
    otaCode: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
  }).isRequired,
  url: PropTypes.string,
  onClose: PropTypes.func.isRequired,
};

export default ChannexIframeModal;
