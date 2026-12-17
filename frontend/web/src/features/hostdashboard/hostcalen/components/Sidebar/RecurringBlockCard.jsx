import React, { useRef, useState } from "react";
import PropTypes from "prop-types";
import { MAX_WEEKDAY_RANGE_DAYS, toKey } from "../../utils/date";

const DAY_MS = 24 * 60 * 60 * 1000;

const WEEKDAYS = [
  { index: 0, short: "Mon", name: "Monday" },
  { index: 1, short: "Tue", name: "Tuesday" },
  { index: 2, short: "Wed", name: "Wednesday" },
  { index: 3, short: "Thu", name: "Thursday" },
  { index: 4, short: "Fri", name: "Friday" },
  { index: 5, short: "Sat", name: "Saturday" },
  { index: 6, short: "Sun", name: "Sunday" },
];

const getStatusText = (blockedCount) => {
  if (blockedCount === null) {
    return "";
  }
  if (blockedCount === 0) {
    return "No days to block. They are already booked or blocked by another calendar.";
  }
  return `Blocked ${blockedCount} ${blockedCount === 1 ? "day" : "days"}.`;
};

export default function RecurringBlockCard({ onBlockWeekdays }) {
  const todayKey = toKey(new Date());
  const lastKey = toKey(new Date(Date.now() + (MAX_WEEKDAY_RANGE_DAYS - 1) * DAY_MS));
  const [weekdays, setWeekdays] = useState([]);
  const [untilKey, setUntilKey] = useState(lastKey);
  const [blockedCount, setBlockedCount] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const latestRequestRef = useRef(0);

  const canBlock = weekdays.length > 0 && untilKey >= todayKey && untilKey <= lastKey;

  const resetResult = () => {
    latestRequestRef.current += 1;
    setBlockedCount(null);
  };

  const toggleWeekday = (index) => {
    resetResult();
    setWeekdays((current) =>
      current.includes(index) ? current.filter((day) => day !== index) : [...current, index]
    );
  };

  return (
    <section className="hc-availability-settings-card hc-recurring-block-card" aria-label="Block recurring days">
      <h3 className="hc-availability-settings-title">Block recurring days</h3>
      <p className="hc-availability-settings-copy">
        Block the same weekday every week, for example every Monday for maintenance. Days that are booked stay as
        they are. You can open a day again from the calendar.
      </p>

      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canBlock || isSaving) {
            return;
          }
          latestRequestRef.current += 1;
          const requestId = latestRequestRef.current;
          setIsSaving(true);
          try {
            const count = (await onBlockWeekdays?.({ weekdays, fromKey: todayKey, untilKey })) ?? null;
            if (requestId === latestRequestRef.current) {
              setBlockedCount(count);
            }
          } finally {
            setIsSaving(false);
          }
        }}
      >
        <fieldset className="hc-recurring-block-days">
          <legend className="hc-availability-settings-section-title">Every</legend>
          {WEEKDAYS.map((weekday) => (
            <label
              key={weekday.index}
              className={`hc-recurring-block-day ${weekdays.includes(weekday.index) ? "is-on" : ""}`}
            >
              <input
                type="checkbox"
                checked={weekdays.includes(weekday.index)}
                onChange={() => toggleWeekday(weekday.index)}
                aria-label={weekday.name}
              />
              {weekday.short}
            </label>
          ))}
        </fieldset>

        <label className="hc-recurring-block-until" htmlFor="hc-recurring-block-until">
          <span>Until</span>
          <input
            id="hc-recurring-block-until"
            type="date"
            className="hc-availability-settings-input"
            min={todayKey}
            max={lastKey}
            value={untilKey}
            onChange={(event) => {
              resetResult();
              setUntilKey(event.target.value);
            }}
          />
        </label>

        <button type="submit" className="hc-availability-settings-save-btn" disabled={!canBlock || isSaving}>
          Block these days
        </button>
        <output className="hc-recurring-block-status">
          {getStatusText(blockedCount)}
        </output>
      </form>
    </section>
  );
}

RecurringBlockCard.propTypes = {
  onBlockWeekdays: PropTypes.func,
};
