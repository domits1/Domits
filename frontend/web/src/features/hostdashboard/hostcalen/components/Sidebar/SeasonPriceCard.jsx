import React, { useRef, useState } from "react";
import PropTypes from "prop-types";
import { MAX_WEEKDAY_RANGE_DAYS, toKey } from "../../utils/date";

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_PRICE = 2;

const dayCount = (fromKey, untilKey) => (Date.parse(`${untilKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / DAY_MS + 1;

const getStatusText = (changedCount) => {
  if (changedCount === null) {
    return "";
  }
  if (changedCount === 0) {
    return "No days to change. They are already booked or blocked by another calendar.";
  }
  return `Changed the price of ${changedCount} ${changedCount === 1 ? "day" : "days"}.`;
};

export default function SeasonPriceCard({ onSetSeasonPrice }) {
  const todayKey = toKey(new Date());
  const lastKey = toKey(new Date(Date.now() + (MAX_WEEKDAY_RANGE_DAYS - 1) * DAY_MS));
  const [fromKey, setFromKey] = useState(todayKey);
  const [untilKey, setUntilKey] = useState(todayKey);
  const [priceInput, setPriceInput] = useState("");
  const [changedCount, setChangedCount] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const latestRequestRef = useRef(0);

  const price = Number(priceInput);
  const days = dayCount(fromKey, untilKey);
  const canApply =
    priceInput !== "" &&
    Number.isFinite(price) &&
    price >= MIN_PRICE &&
    fromKey >= todayKey &&
    untilKey >= fromKey &&
    days <= MAX_WEEKDAY_RANGE_DAYS;

  const change = (setValue) => (event) => {
    latestRequestRef.current += 1;
    setChangedCount(null);
    setValue(event.target.value);
  };

  return (
    <section className="hc-availability-settings-card hc-season-price-card" aria-label="Seasonal price">
      <h3 className="hc-availability-settings-title">Seasonal price</h3>
      <p className="hc-availability-settings-copy">
        Set one nightly price for every day between two dates, for example for the high season. Days that are booked
        stay as they are. You can change a day again from the calendar.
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
            const count = (await onSetSeasonPrice?.({ fromKey, untilKey, price })) ?? null;
            if (requestId === latestRequestRef.current) {
              setChangedCount(count);
            }
          } finally {
            setIsSaving(false);
          }
        }}
      >
        <label className="hc-season-price-field" htmlFor="hc-season-price-from">
          <span>From</span>
          <input
            id="hc-season-price-from"
            type="date"
            className="hc-availability-settings-input"
            min={todayKey}
            max={lastKey}
            value={fromKey}
            onChange={change(setFromKey)}
          />
        </label>
        <label className="hc-season-price-field" htmlFor="hc-season-price-until">
          <span>Until</span>
          <input
            id="hc-season-price-until"
            type="date"
            className="hc-availability-settings-input"
            min={fromKey}
            value={untilKey}
            onChange={change(setUntilKey)}
          />
        </label>
        <label className="hc-season-price-field" htmlFor="hc-season-price-amount">
          <span>Price per night</span>
          <input
            id="hc-season-price-amount"
            type="number"
            min={MIN_PRICE}
            step="1"
            className="hc-availability-settings-input"
            value={priceInput}
            onChange={change(setPriceInput)}
          />
        </label>

        <button type="submit" className="hc-availability-settings-save-btn" disabled={!canApply || isSaving}>
          Set the price
        </button>
        <output className="hc-season-price-status">{getStatusText(changedCount)}</output>
      </form>
    </section>
  );
}

SeasonPriceCard.propTypes = {
  onSetSeasonPrice: PropTypes.func,
};
