import React, { useMemo } from "react";
import PropTypes from "prop-types";
import { getMonthlyOccupancy } from "../../utils/occupancy";

const STATUS_MESSAGES = {
  loading: "Loading bookings...",
  failed: "Bookings are not available right now.",
};

export default function OccupancyCard({ bookedDateKeys, bookingsStatus = "ready" }) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const months = useMemo(
    () => getMonthlyOccupancy({ bookedDateKeys, fromDate: new Date(`${thisMonth}-01T00:00:00Z`) }),
    [bookedDateKeys, thisMonth]
  );

  return (
    <section className="hc-info-card hc-occupancy-card" aria-label="Occupancy">
      <header className="hc-info-card-header">
        <h3 className="hc-info-card-title">Occupancy</h3>
      </header>
      {bookingsStatus === "ready" ? (
        <>
          <p className="hc-occupancy-copy">Nights booked per month. Nights you blocked are not taken out.</p>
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
        </>
      ) : (
        <p className="hc-occupancy-copy">{STATUS_MESSAGES[bookingsStatus] || STATUS_MESSAGES.failed}</p>
      )}
    </section>
  );
}

OccupancyCard.propTypes = {
  bookedDateKeys: PropTypes.arrayOf(PropTypes.string),
  bookingsStatus: PropTypes.oneOf(["loading", "ready", "failed"]),
};
