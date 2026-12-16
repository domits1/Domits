const PUBLIC_PROPERTY_FIELDS = ["id", "title", "subtitle", "description", "status"];

export const PUBLIC_LOCATION_FIELDS = Object.freeze(["country", "city"]);

const PUBLIC_SNAPSHOT_SECTIONS = [
  "amenities",
  "availability",
  "availabilityRestrictions",
  "checkIn",
  "cancellationPolicy",
  "lateCheckin",
  "houseRules",
  "customRules",
  "generalDetails",
  "images",
  "location",
  "pricing",
  "rules",
  "propertyType",
  "technicalDetails",
  "propertyTestStatus",
];

const PUBLIC_CALENDAR_FIELDS = [
  "externalBlockedDates",
  "availableDateKeys",
  "unavailableDateKeys",
  "hasExternalCalendarSync",
  "syncedSourceCount",
  "lastSyncAt",
];

const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const pickFields = (source, fields) => {
  const view = {};
  for (const field of fields) {
    if (field in source) {
      view[field] = source[field];
    }
  }
  return view;
};

export const toPublicLocationView = (location) => (isObject(location) ? pickFields(location, PUBLIC_LOCATION_FIELDS) : null);

export const toPublicWebsitePropertySnapshotView = (snapshot) => {
  if (!isObject(snapshot)) {
    return {};
  }

  const view = pickFields(snapshot, PUBLIC_SNAPSHOT_SECTIONS);
  if (isObject(snapshot.property)) {
    view.property = pickFields(snapshot.property, PUBLIC_PROPERTY_FIELDS);
  }
  if (isObject(snapshot.calendarAvailability)) {
    view.calendarAvailability = pickFields(snapshot.calendarAvailability, PUBLIC_CALENDAR_FIELDS);
  }
  if ("location" in view) {
    view.location = toPublicLocationView(view.location);
  }

  return view;
};

export const SITE_PROPERTY_CARDS_VIEW = "cards";

const CARD_PROPERTY_FIELDS = ["id", "title"];
const CARD_DETAIL_NAMES = new Set(["guests", "bedrooms"]);

const readDetailName = (detail) =>
  String(detail?.detail ?? "")
    .replaceAll(/\s+/g, " ")
    .trim()
    .toLowerCase();

export const toWebsitePropertyCardSnapshot = (snapshot) => {
  const view = toPublicWebsitePropertySnapshotView(snapshot);
  return {
    ...(isObject(view.property) ? { property: pickFields(view.property, CARD_PROPERTY_FIELDS) } : {}),
    ...(Array.isArray(view.images) ? { images: view.images.slice(0, 1) } : {}),
    ...("location" in view ? { location: view.location } : {}),
    ...(Array.isArray(view.generalDetails)
      ? { generalDetails: view.generalDetails.filter((detail) => CARD_DETAIL_NAMES.has(readDetailName(detail))) }
      : {}),
  };
};

export const toSitePropertyCards = (siteProperties) =>
  siteProperties.map((entry) =>
    entry.isMainProperty
      ? entry
      : { ...entry, isCard: true, propertySnapshot: toWebsitePropertyCardSnapshot(entry.propertySnapshot) }
  );
