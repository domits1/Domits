import React from "react";
import PropTypes from "prop-types";
import { fillTemplate, labelFor } from "../../hostowners/utils/ownerText";
import { linkSummaryOf } from "../utils/documentFilters";
import { displayStatusOf } from "../utils/documentStatus";
import { DOCUMENT_DISPLAY_STATUSES, DOCUMENT_VIEWS } from "../utils/documentConstants";
import DocumentFileActions from "./DocumentFileActions";
import DocumentManageActions from "./DocumentManageActions";

const DETAIL_SEPARATOR = " · ";

const STATUS_CLASS_NAMES = Object.freeze({
  [DOCUMENT_DISPLAY_STATUSES.ACTIVE]: "active",
  [DOCUMENT_DISPLAY_STATUSES.EXPIRING_SOON]: "expiring-soon",
  [DOCUMENT_DISPLAY_STATUSES.EXPIRED]: "expired",
});

const isTimestamp = (value) => Number.isSafeInteger(value) && value >= 0;

const nameOrFallback = (name, fallback) => (typeof name === "string" && name.trim() !== "" ? name : fallback);

export const linkSummaryText = (summary, t) => {
  if (!summary.isLinked) {
    return t.notLinked;
  }
  const names = [];
  if (summary.ownerId !== null) {
    names.push(nameOrFallback(summary.ownerName, t.unknownOwner));
  }
  if (summary.propertyId !== null) {
    names.push(nameOrFallback(summary.propertyTitle, t.unknownProperty));
  }
  const more = summary.moreCount > 0 ? [fillTemplate(t.moreLinks, { count: summary.moreCount })] : [];
  return [names.join(DETAIL_SEPARATOR), ...more].filter(Boolean).join(" ");
};

const versionDetails = (version, t, formatDate) => {
  if (!version) {
    return [];
  }
  const uploaded = isTimestamp(version.created_at)
    ? [fillTemplate(t.uploadedOn, { date: formatDate(version.created_at) })]
    : [];
  const number = Number.isSafeInteger(version.version_number)
    ? [fillTemplate(t.version, { number: version.version_number })]
    : [];
  return [...uploaded, ...number];
};

const DocumentCard = ({ document, lookups, t, formatDate, now, view, onRemoved }) => {
  const status = displayStatusOf(document.expiration_date, now);
  const titleId = `host-documents-card-${document.id}`;
  const details = versionDetails(document.current_version, t, formatDate);

  return (
    <article className="host-documents-card" aria-labelledby={titleId}>
      <div className="host-documents-card-header">
        <h3 id={titleId} className="host-documents-card-title">
          {document.title}
        </h3>
        <span className={`host-documents-status host-documents-status--${STATUS_CLASS_NAMES[status]}`}>
          {t.statuses[status]}
        </span>
      </div>
      <p className="host-documents-card-category">{labelFor(t.categories, document.category)}</p>
      <p className="host-documents-card-links">{linkSummaryText(linkSummaryOf(document, lookups), t)}</p>
      {details.length > 0 ? <p className="host-documents-card-details">{details.join(DETAIL_SEPARATOR)}</p> : null}
      {document.current_version ? (
        <DocumentFileActions documentId={document.id} title={document.title} t={t} />
      ) : (
        <p className="host-documents-card-details">{t.noFile}</p>
      )}
      <DocumentManageActions document={document} view={view} t={t} onRemoved={onRemoved} />
    </article>
  );
};

DocumentCard.propTypes = {
  document: PropTypes.shape({
    id: PropTypes.string.isRequired,
    title: PropTypes.string,
    category: PropTypes.string,
    expiration_date: PropTypes.number,
    current_version: PropTypes.shape({
      version_number: PropTypes.number,
      created_at: PropTypes.number,
    }),
    links: PropTypes.arrayOf(PropTypes.shape({ entity_type: PropTypes.string, entity_id: PropTypes.string })),
  }).isRequired,
  lookups: PropTypes.shape({
    ownerNames: PropTypes.instanceOf(Map).isRequired,
    propertyTitles: PropTypes.instanceOf(Map).isRequired,
  }).isRequired,
  t: PropTypes.object.isRequired,
  formatDate: PropTypes.func.isRequired,
  now: PropTypes.number.isRequired,
  view: PropTypes.oneOf(Object.values(DOCUMENT_VIEWS)).isRequired,
  onRemoved: PropTypes.func.isRequired,
};

export default DocumentCard;
