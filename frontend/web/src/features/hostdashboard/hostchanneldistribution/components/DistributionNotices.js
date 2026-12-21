import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";
import { useDistributionTexts } from "../hooks/useDistributionTexts";
import { ENGLISH_TEXTS } from "../utils/distributionTexts";

// Shown instead of the OTA cards when the listing cannot turn on distribution yet (D3).
// Each line links to the page where the host fixes it, so they don't have to find it themselves.
export function NotReadyNotice({ items }) {
  return (
    <div className="host-chdist__empty">
      <ul className="chdist-notice__list">
        {items.map((item) => (
          <li key={item.text} className="host-chdist__empty-text">
            <Link to={item.href}>{item.text}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

NotReadyNotice.propTypes = {
  items: PropTypes.arrayOf(PropTypes.shape({ text: PropTypes.string.isRequired, href: PropTypes.string.isRequired }))
    .isRequired,
};

export const SETTING_UP_MESSAGE = ENGLISH_TEXTS.page.settingUp;

export function SettingUpNotice({ onRetry, busy = false }) {
  const texts = useDistributionTexts();
  return (
    <div className="host-chdist__empty">
      <output className="host-chdist__empty-text">{texts.page.settingUp}</output>
      <button type="button" className="chdist-btn chdist-btn--primary" disabled={busy} onClick={onRetry}>
        {texts.page.retry}
      </button>
    </div>
  );
}

SettingUpNotice.propTypes = {
  onRetry: PropTypes.func.isRequired,
  busy: PropTypes.bool,
};
