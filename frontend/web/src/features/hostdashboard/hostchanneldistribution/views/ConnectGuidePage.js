import React, { useEffect } from "react";
import PropTypes from "prop-types";
import { Link, useLocation, useParams } from "react-router-dom";
import { describeConnectGuide } from "../utils/connectGuides";
import { useDistributionTexts } from "../hooks/useDistributionTexts";
import { fillIn } from "../utils/distributionTexts";
import "../styles/HostChannelDistribution.css";

const DISTRIBUTION_PATH = "/hostdashboard/distribution";

// The arrow is decoration: the link's name stays "Back to Distribution".
const BackLink = ({ label }) => (
  <Link className="host-chdist-guide__back" to={DISTRIBUTION_PATH}>
    <span aria-hidden="true">←</span> {label}
  </Link>
);

BackLink.propTypes = { label: PropTypes.string.isRequired };

// One page per platform with every connect step, opened in a new tab from the connect popups so the
// host can follow it next to the Extranet or the Channex screen.
function ConnectGuidePage() {
  const { platform } = useParams();
  const { hash } = useLocation();
  const texts = useDistributionTexts();
  const guide = describeConnectGuide(platform, texts);

  // A new tab is a fresh page load, and React Router does not scroll to a #hash by itself.
  useEffect(() => {
    if (guide && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [guide, hash]);

  if (!guide) {
    return (
      <div className="host-chdist host-chdist-guide">
        <BackLink label={texts.guide.back} />
        <p className="host-chdist__subtitle">{texts.guide.noGuide}</p>
      </div>
    );
  }

  // Numbering runs on through both parts, so the host follows one count from start to end.
  let nextNumber = 1;
  const sections = guide.sections.map((section) => {
    const start = nextNumber;
    nextNumber += section.steps.length;
    return { ...section, start };
  });

  return (
    <div className="host-chdist host-chdist-guide">
      <BackLink label={texts.guide.back} />
      <h1 className="host-chdist__title">{fillIn(texts.guide.title, { platform: guide.platformName })}</h1>
      {sections.map((section) => (
        <section key={section.id} id={section.id} className="host-chdist-guide__section">
          <h2 className="host-chdist-guide__section-title">{section.title}</h2>
          <ol className="host-chdist-guide__steps" start={section.start}>
            {section.steps.map((step) => (
              <li key={step.text} className="host-chdist-guide__step">
                <p className="host-chdist-guide__text">{step.text}</p>
                {step.image && <img className="host-chdist-guide__image" src={step.image} alt={step.alt} />}
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

export default ConnectGuidePage;
