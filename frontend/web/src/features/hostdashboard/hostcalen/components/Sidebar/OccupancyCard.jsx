import React, { useMemo } from "react";
import PropTypes from "prop-types";
import { getMonthlyOccupancy } from "../../utils/occupancy";

export default function OccupancyCard({ bookedDateKeys }) {
  const months = useMemo(
    () => getMonthlyOccupancy({ bookedDateKeys, fromDate: new Date() }),
    [bookedDateKeys]
  );

  return (
    <section className="hc-info-card hc-occupancy-card" aria-label="Occupancy">
      <header className="hc-info-card-header">
        <h3 className="hc-info-card-title">Occupancy</h3>
      </header>
      <ul className="hc-occupancy-list">
        {months.map((month) => (
          <li key={month.key} className="hc-occupancy-row">
            <span className="hc-occupancy-month">{month.label}</span>
            <span className="hc-occupancy-track" aria-hidden="true">
              <span className="hc-occupancy-fill" style={{ width: `${month.percent}%` }} />
            </span>
            <span className="hc-occupancy-value">
              {month.bookedNights} of {month.totalNights} nights ({month.percent}%)
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

OccupancyCard.propTypes = {
  bookedDateKeys: PropTypes.arrayOf(PropTypes.string),
};
