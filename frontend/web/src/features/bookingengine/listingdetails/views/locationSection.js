import { useContext } from "react";
import PropTypes from "prop-types";
import { FaMapMarkerAlt } from "react-icons/fa";
import { LanguageContext } from "../../../../context/LanguageContext.js";
import en from "../../../../content/en.json";
import nl from "../../../../content/nl.json";
import de from "../../../../content/de.json";
import es from "../../../../content/es.json";
import { getGuestMap } from "../utils/approximateMapArea.js";

const contentByLanguage = { en, nl, de, es };

const buildLocationLabel = (location = {}) => {
  return [location?.city, location?.country].filter(Boolean).join(", ");
};

const LocationSection = ({ location }) => {
  const { language } = useContext(LanguageContext);
  const t = (contentByLanguage[language] ?? contentByLanguage.en).listingDetails.location;

  const locationLabel = buildLocationLabel(location);
  const hasUsableLocation = Boolean(location?.city || location?.country);
  const { url: mapUrl, circleDiameterPixels } = getGuestMap(location);

  return (
    <section className="location-section">
      <div className="location-section__header">
        <span className="location-section__icon" aria-hidden="true">
          <FaMapMarkerAlt />
        </span>
        <div>
          <h3 className="location-section__title">{t.title}</h3>
          {locationLabel && <p className="location-section__subtitle">{locationLabel}</p>}
        </div>
      </div>

      {hasUsableLocation ? (
        <>
          <div className="location-section__map-shell">
            <iframe
              className="location-section__map"
              title={t.title}
              src={mapUrl}
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
            <div className="location-section__map-lock location-section__map-lock--tr" aria-hidden="true" />
            <div className="location-section__map-lock location-section__map-lock--btm" aria-hidden="true" />
            <div
              className={`location-section__approx-overlay${circleDiameterPixels ? " location-section__approx-overlay--point" : ""}`}
              style={circleDiameterPixels ? { "--approx-area-size": `${circleDiameterPixels}px` } : undefined}
              aria-hidden="true"
            />
          </div>
          <p className="location-section__disclaimer">{t.disclaimer}</p>
        </>
      ) : (
        <p className="location-section__unavailable">{t.unavailable}</p>
      )}
    </section>
  );
};

LocationSection.propTypes = {
  location: PropTypes.shape({
    street: PropTypes.string,
    houseNumber: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
    city: PropTypes.string,
    country: PropTypes.string,
    latitude: PropTypes.number,
    longitude: PropTypes.number,
  }),
};

export default LocationSection;
