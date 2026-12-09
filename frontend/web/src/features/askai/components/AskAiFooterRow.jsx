import React, { useState } from "react";
import PropTypes from "prop-types";
import Toast from "../../../components/toast/Toast";
import { ASK_AI_PROVIDERS, ASK_AI_STRATEGY_CLIPBOARD } from "../constants/askAiProviders";
import { ASK_AI_LOGOS } from "../constants/askAiLogos";
import { buildAskAiUrl } from "../utils/buildAskAiUrl";
import { buildDomitsPrompt } from "../utils/buildDomitsPrompt";
import { copyTextToClipboard } from "../utils/copyTextToClipboard";
import { trackEvent } from "../../../utils/trackEvent";
import {
  ASK_AI_CLICK_EVENT,
  ASK_AI_LOCATION_FOOTER,
  ASK_AI_PARAM_LANGUAGE,
  ASK_AI_PARAM_LOCATION,
  ASK_AI_PARAM_PROVIDER,
  ASK_AI_PARAM_STRATEGY,
} from "../constants/askAiTracking";
import styles from "./AskAiFooterRow.module.css";

const NO_TOAST = { message: "", status: "info" };

const pickToast = (provider, copied, labels) => {
  if (!copied) {
    return { message: labels.toastCopyFailed, status: "error" };
  }
  if (provider.strategy === ASK_AI_STRATEGY_CLIPBOARD) {
    return { message: labels.toastPaste.replace("{name}", provider.name), status: "info" };
  }
  return { message: labels.toastCopiedToo, status: "info" };
};

const AskAiFooterRow = ({ language, labels }) => {
  const [toast, setToast] = useState(NO_TOAST);
  const prompt = buildDomitsPrompt(language);

  const handleClick = async (provider) => {
    const copying = copyTextToClipboard(prompt);
    trackEvent(ASK_AI_CLICK_EVENT, {
      [ASK_AI_PARAM_PROVIDER]: provider.id,
      [ASK_AI_PARAM_STRATEGY]: provider.strategy,
      [ASK_AI_PARAM_LANGUAGE]: language,
      [ASK_AI_PARAM_LOCATION]: ASK_AI_LOCATION_FOOTER,
    });
    setToast(pickToast(provider, await copying, labels));
  };

  return (
    <section className={styles.row}>
      <h4 className={styles.heading}>{labels.heading}</h4>
      <ul className={styles.buttons}>
        {ASK_AI_PROVIDERS.map((provider) => (
          <li key={provider.id}>
            <a
              href={buildAskAiUrl(provider, prompt)}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.button}
              aria-label={labels.ariaLabel.replace("{name}", provider.name)}
              onClick={() => handleClick(provider)}>
              <img src={ASK_AI_LOGOS[provider.id]} alt="" className={styles.logo} />
              <span>{provider.name}</span>
            </a>
          </li>
        ))}
      </ul>
      <p className={styles.hint}>{labels.pasteHint}</p>
      {toast.message && (
        <div className={styles.toastAnchor}>
          <Toast message={toast.message} status={toast.status} onClose={() => setToast(NO_TOAST)} />
        </div>
      )}
    </section>
  );
};

AskAiFooterRow.propTypes = {
  language: PropTypes.string,
  labels: PropTypes.shape({
    heading: PropTypes.string.isRequired,
    ariaLabel: PropTypes.string.isRequired,
    pasteHint: PropTypes.string.isRequired,
    toastCopiedToo: PropTypes.string.isRequired,
    toastPaste: PropTypes.string.isRequired,
    toastCopyFailed: PropTypes.string.isRequired,
  }).isRequired,
};

export default AskAiFooterRow;
