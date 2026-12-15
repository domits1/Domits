import {
  DEFAULT_WEBSITE_SECTION_PANEL_COLOR,
  resolveWebsiteSectionPanelColor,
} from "./websiteSectionPanelConfig";
export { normalizeWebsiteSectionPanelColorOverride as normalizeWebsiteCalendarPanelColorOverride } from "./websiteSectionPanelConfig";

export const DEFAULT_WEBSITE_CALENDAR_PANEL_COLORS = Object.freeze({
  default: DEFAULT_WEBSITE_SECTION_PANEL_COLOR,
  "panorama-landing": "#fbf8f2",
});

export const DEFAULT_WEBSITE_CALENDAR_TITLES = Object.freeze({
  default: "Availability",
  "panorama-landing": "Plan Your Stay",
});

export const getDefaultWebsiteCalendarPanelColor = (templateKey = "") =>
  DEFAULT_WEBSITE_CALENDAR_PANEL_COLORS[String(templateKey || "").trim()] ||
  DEFAULT_WEBSITE_CALENDAR_PANEL_COLORS.default;

export const getDefaultWebsiteCalendarTitle = (templateKey = "") =>
  DEFAULT_WEBSITE_CALENDAR_TITLES[String(templateKey || "").trim()] ||
  DEFAULT_WEBSITE_CALENDAR_TITLES.default;

const DEFAULT_WEBSITE_CALENDAR_DESCRIPTIONS = Object.freeze({
  en: "Select your dates to see availability and the price of your stay.",
  nl: "Kies je data om de beschikbaarheid en de prijs van je verblijf te zien.",
  de: "Wähle deine Reisedaten, um Verfügbarkeit und Preis deines Aufenthalts zu sehen.",
  es: "Elige tus fechas para ver la disponibilidad y el precio de tu estancia.",
});

const READ_ONLY_WEBSITE_CALENDAR_DESCRIPTIONS = Object.freeze({
  en: "See which dates are still available for your stay.",
  nl: "Bekijk welke data nog beschikbaar zijn voor je verblijf.",
  de: "Sieh nach, welche Daten für deinen Aufenthalt noch frei sind.",
  es: "Consulta qué fechas siguen disponibles para tu estancia.",
});

const OLD_DEVELOPER_CALENDAR_DESCRIPTIONS = new Set([
  "Imported external bookings and PMS blocked or booked dates are shown below. Live quote requests still validate current availability before a guest can continue.",
  "No external bookings or PMS blocked or booked dates have been imported yet. Live quote requests still validate current availability before a guest can continue.",
  "Live quote requests still validate current availability before a guest can continue.",
]);

export const resolveWebsiteSiteLocale = (locale) => {
  const language = String(locale || "")
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  return Object.hasOwn(DEFAULT_WEBSITE_CALENDAR_DESCRIPTIONS, language) ? language : "en";
};

export const getDefaultWebsiteCalendarDescription = ({ locale = "en" } = {}) =>
  DEFAULT_WEBSITE_CALENDAR_DESCRIPTIONS[resolveWebsiteSiteLocale(locale)];

export const resolveGuestCalendarSection = ({ calendarSection, source, visibility } = {}) => {
  const locale = resolveWebsiteSiteLocale(source?.locale);
  const isDefaultText = calendarSection?.description === DEFAULT_WEBSITE_CALENDAR_DESCRIPTIONS[locale];
  return visibility?.quotePanel === true || !isDefaultText
    ? calendarSection
    : { ...calendarSection, description: READ_ONLY_WEBSITE_CALENDAR_DESCRIPTIONS[locale] };
};

export const readWebsiteCalendarDescriptionOverride = (value) => {
  const text = String(value || "").trim();
  return OLD_DEVELOPER_CALENDAR_DESCRIPTIONS.has(text.replaceAll(/\s+/g, " ")) ? "" : text;
};

export const resolveWebsiteCalendarPanelColor = (value, templateKey = "") => {
  return resolveWebsiteSectionPanelColor(
    value,
    getDefaultWebsiteCalendarPanelColor(templateKey)
  );
};
