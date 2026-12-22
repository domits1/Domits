import React, { useRef, useState } from "react";
import PropTypes from "prop-types";
import { MAX_WEEKDAY_RANGE_DAYS, toKey } from "../../utils/date";

const DAY_MS = 24 * 60 * 60 * 1000;

const dayCount = (fromKey, untilKey) => (Date.parse(`${untilKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / DAY_MS + 1;

const parseStay = (input) => (input === "" ? null : Number(input));

const isValidStay = (stay) => stay === null || (Number.isInteger(stay) && stay >= 1);

const getStatusText = (changedCount) => {
  if (changedCount === null) {
    return "";
  }
  if (changedCount === 0) {
    return "No days to change.";
  }
  return `Changed the stay rules of ${changedCount} ${changedCount === 1 ? "day" : "days"}.`;
};

export default function SeasonStayCard({ onSetSeasonStay }) {
  const todayKey = toKey(new Date());
  const lastKey = toKey(new Date(Date.now() + (MAX_WEEKDAY_RANGE_DAYS - 1) * DAY_MS));
  const [fromKey, setFromKey] = useState(todayKey);
  const [untilKey, setUntilKey] = useState(todayKey);
  const [minStayInput, setMinStayInput] = useState("");
  const [maxStayInput, setMaxStayInput] = useState("");
  const [changedCount, setChangedCount] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const latestRequestRef = useRef(0);

  const minStay = parseStay(minStayInput);
  const maxStay = parseStay(maxStayInput);
  const canApply =
    isValidStay(minStay) &&
    isValidStay(maxStay) &&
    (minStay !== null || maxStay !== null) &&
    (minStay === null || maxStay === null || maxStay >= minStay) &&
    fromKey >= todayKey &&
    untilKey >= fromKey &&
    dayCount(fromKey, untilKey) <= MAX_WEEKDAY_RANGE_DAYS;

  const change = (setValue) => (event) => {
    latestRequestRef.current += 1;
    setChangedCount(null);
    setValue(event.target.value);
  };

  return (
    <section className="hc-availability-settings-card hc-season-stay-card" aria-label="Seasonal stay rules">
      <h3 className="hc-availability-settings-title">Seasonal stay rules</h3>
      <p className="hc-availability-settings-copy">
        Set a minimum and a maximum stay for every day between two dates, for example for the high season. Leave one
        empty to keep it as it is. You can change a day again from the calendar.
      </p>

      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          if (!canApply || isSaving) {
            return;
          }
          latestRequestRef.current += 1;
          const requestId = latestRequestRef.current;
          setIsSaving(true);
          try {
            const count = (await onSetSeasonStay?.({ fromKey, untilKey, minStay, maxStay })) ?? null;
            if (requestId === latestRequestRef.current) {
              setChangedCount(count);
            }
          } finally {
            setIsSaving(false);
          }
        }}
      >
        <label className="hc-season-stay-field" htmlFor="hc-season-stay-from">
          <span>From</span>
          <input
            id="hc-season-stay-from"
            type="date"
            className="hc-availability-settings-input"
            min={todayKey}
            max={lastKey}
            value={fromKey}
            onChange={change(setFromKey)}
          />
        </label>
        <label className="hc-season-stay-field" htmlFor="hc-season-stay-until">
          <span>Until</span>
          <input
            id="hc-season-stay-until"
            type="date"
            className="hc-availability-settings-input"
            min={fromKey}
            value={untilKey}
            onChange={change(setUntilKey)}
          />
        </label>
        <label className="hc-season-stay-field" htmlFor="hc-season-stay-min">
          <span>Minimum stay (nights)</span>
          <input
            id="hc-season-stay-min"
            type="number"
            min="1"
            step="1"
            className="hc-availability-settings-input"
            value={minStayInput}
            onChange={change(setMinStayInput)}
          />
        </label>
        <label className="hc-season-stay-field" htmlFor="hc-season-stay-max">
          <span>Maximum stay (nights)</span>
          <input
            id="hc-season-stay-max"
            type="number"
            min="1"
            step="1"
            className="hc-availability-settings-input"
            value={maxStayInput}
            onChange={change(setMaxStayInput)}
          />
        </label>

        <button type="submit" className="hc-availability-settings-save-btn" disabled={!canApply || isSaving}>
          Set the stay rules
        </button>
        <output className="hc-season-stay-status">{getStatusText(changedCount)}</output>
      </form>
    </section>
  );
}

SeasonStayCard.propTypes = {
  onSetSeasonStay: PropTypes.func,
};
