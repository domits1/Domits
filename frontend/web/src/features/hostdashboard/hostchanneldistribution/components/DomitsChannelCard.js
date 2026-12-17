import React from "react";
import PropTypes from "prop-types";
import { Link } from "react-router-dom";

// A Domits card (#4322): the same tile as a platform card, with a link instead of a switch.
// `state` comes from describeDomitsOtaCard or describeDirectBookingsCard (utils/domitsChannels.js).
function DomitsChannelCard({ name, icon, state }) {
  return (
    <div className="chdist-card chdist-card--tile">
      <div className="chdist-card__row">
        {icon}
        <span className={`chdist-badge chdist-badge--${state.tone}`}>{state.label}</span>
      </div>
      <span className="chdist-card__name">{name}</span>
      {state.description && <p className="chdist-card__description">{state.description}</p>}
      {state.note && <p className="chdist-card__meta">{state.note}</p>}
      {state.link && (
        <Link className="chdist-card__link" to={state.link.href}>
          {state.link.text}
        </Link>
      )}
    </div>
  );
}

DomitsChannelCard.propTypes = {
  name: PropTypes.string.isRequired,
  icon: PropTypes.node.isRequired,
  state: PropTypes.shape({
    label: PropTypes.string.isRequired,
    tone: PropTypes.string.isRequired,
    description: PropTypes.string,
    note: PropTypes.string,
    link: PropTypes.shape({ text: PropTypes.string.isRequired, href: PropTypes.string.isRequired }),
  }).isRequired,
};

export default DomitsChannelCard;
