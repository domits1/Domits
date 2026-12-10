import React, { useEffect } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { describeConnectGuide } from "../utils/connectGuides";
import "../styles/HostChannelDistribution.css";

const DISTRIBUTION_PATH = "/hostdashboard/distribution";

// The arrow is decoration: the link's name stays "Back to Distribution".
const BackLink = () => (
  <Link className="host-chdist-guide__back" to={DISTRIBUTION_PATH}>
    <span aria-hidden="true">←</span> Back to Distribution
  </Link>
);

// One page per platform with every connect step, opened in a new tab from the connect popups so the
// host can follow it next to the Extranet or the Channex screen.
function ConnectGuidePage() {
  const { platform } = useParams();
  const { hash } = useLocation();
  const guide = describeConnectGuide(platform);

  // A new tab is a fresh page load, and React Router does not scroll to a #hash by itself.
  useEffect(() => {
    if (guide && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [guide, hash]);

  if (!guide) {
    return (
      <div className="host-chdist host-chdist-guide">
        <BackLink />
        <p className="host-chdist__subtitle">We don&apos;t have a guide for this platform yet.</p>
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
      <BackLink />
      <h1 className="host-chdist__title">Connect {guide.platformName}</h1>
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
