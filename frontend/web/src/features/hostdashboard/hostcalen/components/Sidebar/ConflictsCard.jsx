import React from "react";
import PropTypes from "prop-types";
import { monthNames } from "../../utils/date";

const MAX_SHOWN_RANGES = 5;

const formatKey = (key) => {
  const [year, month, day] = key.split("-").map(Number);
  return `${monthNames[month - 1].slice(0, 3)} ${day}, ${year}`;
};

const formatRange = ({ fromKey, toKey, nights }) => {
  const nightsText = `${nights} ${nights === 1 ? "night" : "nights"}`;
  return fromKey === toKey ? `${formatKey(fromKey)} (${nightsText})` : `${formatKey(fromKey)} - ${formatKey(toKey)} (${nightsText})`;
};

export default function ConflictsCard({ conflicts }) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) {
    return null;
  }

  const shown = conflicts.slice(0, MAX_SHOWN_RANGES);
  const hidden = conflicts.length - shown.length;

  return (
    <section className="hc-info-card hc-conflicts-card" aria-label="Calendar conflicts">
      <header className="hc-info-card-header">
        <h3 className="hc-info-card-title">Conflicts</h3>
      </header>
      <p className="hc-conflicts-copy">
        These nights are booked on Domits and blocked by a connected calendar. Check them with the guest or the other
        channel.
      </p>
      <ul className="hc-conflicts-list">
        {shown.map((range) => (
          <li key={range.fromKey}>{formatRange(range)}</li>
        ))}
      </ul>
      {hidden > 0 ? <p className="hc-conflicts-more">and {hidden} more</p> : null}
    </section>
  );
}

ConflictsCard.propTypes = {
  conflicts: PropTypes.arrayOf(
    PropTypes.shape({
      fromKey: PropTypes.string.isRequired,
      toKey: PropTypes.string.isRequired,
      nights: PropTypes.number.isRequired,
    })
  ),
};
