import React, { useId } from "react";
import PropTypes from "prop-types";
import styles from "./QuoteAvailabilitySection.module.scss";

function ContactField({ id, label, type, autoComplete, value, error, disabled, onChange }) {
  const errorId = `${id}-error`;

  return (
    <div className={styles.formField}>
      <label htmlFor={id} className={styles.fieldLabel}>
        {label}
      </label>
      <input
        id={id}
        className={`${styles.input} ${error ? styles.inputInvalid : ""}`.trim()}
        type={type}
        autoComplete={autoComplete}
        value={value}
        disabled={disabled}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p id={errorId} className={styles.fieldError}>
          {error}
        </p>
      ) : null}
    </div>
  );
}

ContactField.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  type: PropTypes.string.isRequired,
  autoComplete: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  error: PropTypes.string,
  disabled: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
};

export const houseRulesBoxPropType = PropTypes.shape({
  rules: PropTypes.arrayOf(PropTypes.string).isRequired,
  accepted: PropTypes.bool.isRequired,
  onChange: PropTypes.func.isRequired,
});

export const NO_HOUSE_RULES_BOX = Object.freeze({ rules: [], accepted: false, onChange: () => {} });

function HouseRulesField({ id, houseRulesBox, error, disabled }) {
  const errorId = `${id}-error`;

  return (
    <fieldset className={styles.houseRules}>
      <legend className={styles.fieldLabel}>House rules</legend>
      <ul className={styles.houseRulesList}>
        {houseRulesBox.rules.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ul>
      <label className={styles.houseRulesAccept}>
        <input
          id={id}
          type="checkbox"
          checked={houseRulesBox.accepted}
          disabled={disabled}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => houseRulesBox.onChange(event.target.checked)}
        />
        <span>I have read the house rules and accept them.</span>
      </label>
      {error ? (
        <p id={errorId} className={styles.fieldError}>
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

HouseRulesField.propTypes = {
  id: PropTypes.string.isRequired,
  houseRulesBox: houseRulesBoxPropType.isRequired,
  error: PropTypes.string,
  disabled: PropTypes.bool.isRequired,
};

export default function BookingRequestForm({
  guest,
  onGuestChange,
  onSubmit,
  isSubmitting = false,
  fieldErrors = {},
  formError = "",
  houseRulesBox = NO_HOUSE_RULES_BOX,
}) {
  const fieldIdPrefix = useId();

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}>
      <ContactField
        id={`${fieldIdPrefix}-name`}
        label="Your name"
        type="text"
        autoComplete="name"
        value={guest?.name || ""}
        error={fieldErrors?.name || ""}
        disabled={isSubmitting}
        onChange={(value) => onGuestChange("name", value)}
      />
      <ContactField
        id={`${fieldIdPrefix}-email`}
        label="Email address"
        type="email"
        autoComplete="email"
        value={guest?.email || ""}
        error={fieldErrors?.email || ""}
        disabled={isSubmitting}
        onChange={(value) => onGuestChange("email", value)}
      />
      {houseRulesBox.rules.length > 0 ? (
        <HouseRulesField
          id={`${fieldIdPrefix}-house-rules`}
          houseRulesBox={houseRulesBox}
          error={fieldErrors?.acceptsHouseRules || ""}
          disabled={isSubmitting}
        />
      ) : null}
      {formError ? (
        <p className={styles.fieldError} role="alert">
          {formError}
        </p>
      ) : null}
      <button type="submit" className={styles.action} disabled={isSubmitting}>
        {isSubmitting ? "Sending…" : "Request to book"}
      </button>
      <p className={styles.hint}>Nothing is booked until the host confirms your request.</p>
    </form>
  );
}

BookingRequestForm.propTypes = {
  guest: PropTypes.shape({
    name: PropTypes.string,
    email: PropTypes.string,
  }).isRequired,
  onGuestChange: PropTypes.func.isRequired,
  onSubmit: PropTypes.func.isRequired,
  isSubmitting: PropTypes.bool,
  fieldErrors: PropTypes.shape({
    name: PropTypes.string,
    email: PropTypes.string,
    acceptsHouseRules: PropTypes.string,
  }),
  formError: PropTypes.string,
  houseRulesBox: houseRulesBoxPropType,
};
