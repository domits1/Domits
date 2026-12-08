import React, { useRef } from "react";
import PropTypes from "prop-types";
import { ownerName } from "../../hostowners/utils/ownerText";
import { propertyChoices } from "../../hostowners/utils/shareRules";
import { DOCUMENT_CATEGORIES, DOCUMENT_TABS } from "../utils/documentConstants";

const ID_PREFIX = "host-documents";

export const DOCUMENT_TAB_PANEL_ID = `${ID_PREFIX}-tab-panel`;

export const documentTabId = (tab) => `${ID_PREFIX}-tab-${tab}`;

const TAB_KEY_STEPS = Object.freeze({ ArrowRight: 1, ArrowLeft: -1 });

const FilterSelect = ({ id, label, allLabel, value, options, onChange }) => (
  <div className="host-documents-filter">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{allLabel}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  </div>
);

FilterSelect.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  allLabel: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({ value: PropTypes.string, label: PropTypes.string })).isRequired,
  onChange: PropTypes.func.isRequired,
};

const DocumentFilters = ({ filters, counts, owners, propertyOptions, t, onChange }) => {
  const tabRefs = useRef({});

  const categoryOptions = DOCUMENT_CATEGORIES.map((category) => ({ value: category, label: t.categories[category] }));
  const ownerOptions = owners.map((owner) => ({ value: owner.id, label: ownerName(owner) }));
  const propertyOptionsWithLabels = propertyChoices(propertyOptions, t.unknownProperty);

  const handleTabKeyDown = (event) => {
    const step = TAB_KEY_STEPS[event.key];
    if (step === undefined) {
      return;
    }
    event.preventDefault();
    const index = DOCUMENT_TABS.indexOf(filters.tab);
    const next = DOCUMENT_TABS[(index + step + DOCUMENT_TABS.length) % DOCUMENT_TABS.length];
    onChange("tab", next);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="host-documents-filters">
      <input
        type="search"
        className="host-documents-search"
        aria-label={t.searchLabel}
        placeholder={t.searchPlaceholder}
        value={filters.search}
        onChange={(event) => onChange("search", event.target.value)}
      />
      <fieldset className="host-documents-filter-row">
        <legend className="host-documents-visually-hidden">{t.filtersLabel}</legend>
        <FilterSelect
          id={`${ID_PREFIX}-category`}
          label={t.categoryFilter}
          allLabel={t.allCategories}
          value={filters.category}
          options={categoryOptions}
          onChange={(value) => onChange("category", value)}
        />
        <FilterSelect
          id={`${ID_PREFIX}-owner`}
          label={t.ownerFilter}
          allLabel={t.allOwners}
          value={filters.ownerId}
          options={ownerOptions}
          onChange={(value) => onChange("ownerId", value)}
        />
        <FilterSelect
          id={`${ID_PREFIX}-property`}
          label={t.propertyFilter}
          allLabel={t.allProperties}
          value={filters.propertyId}
          options={propertyOptionsWithLabels}
          onChange={(value) => onChange("propertyId", value)}
        />
      </fieldset>
      <div className="host-documents-tabs" role="tablist" aria-label={t.tabsLabel} onKeyDown={handleTabKeyDown}>
        {DOCUMENT_TABS.map((tab) => {
          const isSelected = filters.tab === tab;
          return (
            <button
              key={tab}
              ref={(element) => {
                tabRefs.current[tab] = element;
              }}
              type="button"
              role="tab"
              id={documentTabId(tab)}
              className={`host-documents-tab${isSelected ? " is-active" : ""}`}
              aria-selected={isSelected}
              aria-controls={DOCUMENT_TAB_PANEL_ID}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onChange("tab", tab)}>
              {t.tabs[tab]} <span className="host-documents-tab-count">{counts[tab]}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

DocumentFilters.propTypes = {
  filters: PropTypes.shape({
    search: PropTypes.string.isRequired,
    category: PropTypes.string.isRequired,
    ownerId: PropTypes.string.isRequired,
    propertyId: PropTypes.string.isRequired,
    tab: PropTypes.string.isRequired,
  }).isRequired,
  counts: PropTypes.objectOf(PropTypes.number).isRequired,
  owners: PropTypes.arrayOf(PropTypes.object).isRequired,
  propertyOptions: PropTypes.arrayOf(PropTypes.object).isRequired,
  t: PropTypes.object.isRequired,
  onChange: PropTypes.func.isRequired,
};

export default DocumentFilters;
