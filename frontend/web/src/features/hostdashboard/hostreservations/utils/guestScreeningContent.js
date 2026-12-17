import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";

const CONTENT_BY_LANGUAGE = {
  en: en.guestScreening,
  nl: nl.guestScreening,
  de: de.guestScreening,
  es: es.guestScreening,
};

export const resolveGuestScreening = (screening, language) => {
  const t = CONTENT_BY_LANGUAGE[language] ?? CONTENT_BY_LANGUAGE.en;
  const status = screening?.status;
  if (!Object.hasOwn(t.statuses, String(status))) {
    return null;
  }
  return { t, status, ...t.statuses[status] };
};
