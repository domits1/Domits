import React from "react";
import PropTypes from "prop-types";

// Two arrows in a circle. Decorative: the button text next to it already says Refresh or Refreshing…
function RefreshIcon({ turning = false }) {
  const className = turning ? "host-chdist__refresh-icon host-chdist__refresh-icon--turning" : "host-chdist__refresh-icon";
  return (
    <svg className={className} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path d="M18.9 3v4.6h-4.6M5.1 21v-4.6h4.6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

RefreshIcon.propTypes = {
  turning: PropTypes.bool,
};

export default RefreshIcon;
