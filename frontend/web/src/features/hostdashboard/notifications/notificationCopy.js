export const notificationCopy = {
  en: {
    locale: "en-GB", label: "Review notifications", title: "Notifications",
    count: (count) => `Review notifications, ${count} unread`,
    loading: "Loading notifications…", error: "Unable to load notifications. Please try again later.",
    empty: "No notifications yet.", read: "Read", unread: "Unread",
    review: "New review", low: "Low rating", declining: "Declining ratings", overdue: "Overdue response",
  },
  nl: {
    locale: "nl-NL", label: "Beoordelingsmeldingen", title: "Meldingen",
    count: (count) => `Beoordelingsmeldingen, ${count} ongelezen`,
    loading: "Meldingen laden…", error: "Meldingen konden niet worden geladen. Probeer het later opnieuw.",
    empty: "Nog geen meldingen.", read: "Gelezen", unread: "Ongelezen",
    review: "Nieuwe beoordeling", low: "Lage beoordeling", declining: "Dalende beoordelingen",
    overdue: "Reactietermijn verstreken",
  },
  de: {
    locale: "de-DE", label: "Bewertungsbenachrichtigungen", title: "Benachrichtigungen",
    count: (count) => `Bewertungsbenachrichtigungen, ${count} ungelesen`,
    loading: "Benachrichtigungen werden geladen…",
    error: "Benachrichtigungen konnten nicht geladen werden. Bitte versuche es später erneut.",
    empty: "Noch keine Benachrichtigungen.", read: "Gelesen", unread: "Ungelesen",
    review: "Neue Bewertung", low: "Niedrige Bewertung", declining: "Sinkende Bewertungen",
    overdue: "Antwortfrist abgelaufen",
  },
  es: {
    locale: "es-ES", label: "Notificaciones de reseñas", title: "Notificaciones",
    count: (count) => `Notificaciones de reseñas, ${count} sin leer`,
    loading: "Cargando notificaciones…", error: "No se pudieron cargar las notificaciones. Inténtalo más tarde.",
    empty: "Aún no hay notificaciones.", read: "Leída", unread: "Sin leer",
    review: "Nueva reseña", low: "Valoración baja", declining: "Valoraciones a la baja",
    overdue: "Plazo de respuesta vencido",
  },
};
