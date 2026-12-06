import { ownerName } from "../../hostowners/utils/ownerText";
import { displayStatusOf } from "./documentStatus";
import { ALL_DOCUMENTS_TAB, DOCUMENT_TABS, OWNER_ENTITY_TYPE, PROPERTY_ENTITY_TYPE } from "./documentConstants";

const normalizeText = (value) => (typeof value === "string" ? value.trim().toLocaleLowerCase() : "");

const isSelected = (value) => typeof value === "string" && value !== "";

const linksOf = (document) => (Array.isArray(document?.links) ? document.links : []);

const linkedIds = (document, entityType) =>
  linksOf(document)
    .filter((link) => link.entity_type === entityType)
    .map((link) => link.entity_id);

export const buildNameLookups = ({ owners = [], propertyOptions = [] } = {}) => ({
  ownerNames: new Map(owners.map((owner) => [owner.id, ownerName(owner)])),
  propertyTitles: new Map(propertyOptions.map((option) => [option.value, option.title])),
});

const searchableTexts = (document, lookups) => [
  document.title,
  document.current_version?.file_name,
  ...linkedIds(document, OWNER_ENTITY_TYPE).map((id) => lookups.ownerNames.get(id)),
  ...linkedIds(document, PROPERTY_ENTITY_TYPE).map((id) => lookups.propertyTitles.get(id)),
];

const matchesSearch = (document, search, lookups) => {
  const term = normalizeText(search);
  return term === "" || searchableTexts(document, lookups).some((text) => normalizeText(text).includes(term));
};

const matchesCategory = (document, category) => !isSelected(category) || document.category === category;

const matchesLink = (document, entityType, entityId) =>
  !isSelected(entityId) || linkedIds(document, entityType).includes(entityId);

const matchesFilters = (document, filters, lookups) =>
  matchesSearch(document, filters.search, lookups) &&
  matchesCategory(document, filters.category) &&
  matchesLink(document, OWNER_ENTITY_TYPE, filters.ownerId) &&
  matchesLink(document, PROPERTY_ENTITY_TYPE, filters.propertyId);

const matchesTab = (document, tab, now) =>
  !isSelected(tab) || tab === ALL_DOCUMENTS_TAB || displayStatusOf(document.expiration_date, now) === tab;

export const filterDocuments = (documents, filters, lookups, now) =>
  documents.filter((document) => matchesFilters(document, filters, lookups) && matchesTab(document, filters.tab, now));

export const countDocumentsByTab = (documents, filters, lookups, now) => {
  const counts = Object.fromEntries(DOCUMENT_TABS.map((tab) => [tab, 0]));
  for (const document of documents) {
    if (matchesFilters(document, filters, lookups)) {
      counts[ALL_DOCUMENTS_TAB] += 1;
      counts[displayStatusOf(document.expiration_date, now)] += 1;
    }
  }
  return counts;
};

export const linkSummaryOf = (document, lookups) => {
  const links = linksOf(document);
  const [ownerId = null] = linkedIds(document, OWNER_ENTITY_TYPE);
  const [propertyId = null] = linkedIds(document, PROPERTY_ENTITY_TYPE);
  const shownCount = [ownerId, propertyId].filter((id) => id !== null).length;
  return {
    isLinked: links.length > 0,
    ownerId,
    ownerName: ownerId === null ? null : (lookups.ownerNames.get(ownerId) ?? null),
    propertyId,
    propertyTitle: propertyId === null ? null : (lookups.propertyTitles.get(propertyId) ?? null),
    moreCount: links.length - shownCount,
  };
};
