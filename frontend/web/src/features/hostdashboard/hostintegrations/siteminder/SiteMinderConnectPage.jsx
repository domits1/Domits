import React, { useContext } from "react";
import PropTypes from "prop-types";
import { Link, Navigate } from "react-router-dom";
import { LanguageContext } from "../../../../context/LanguageContext";
import { resolveIntegrationContent } from "../utils/integrationContent";
import { INTEGRATIONS_PATH, TALK_TO_SALES_PATH } from "../utils/integrationCatalog";
import { isSiteMinderEnabled } from "./siteMinderApi";
import SiteMinderLinkOutcome from "./SiteMinderLinkOutcome";
import SiteMinderRoomRow from "./SiteMinderRoomRow";
import { LOAD_STATE, roomKey, useSiteMinderConnect } from "./useSiteMinderConnect";
import "../HostIntegrations.scss";

function HotelCard({ hotel, texts, propertyTitles, freeProperties, isBusy, linkingKey, outcome, onLink, onRetry }) {
  const hasRooms = hotel.rooms.length > 0;

  return (
    <section className="host-integrations-card siteminder-hotel">
      <h2>{texts.hotel.replace("{code}", () => hotel.hotelCode)}</h2>

      {hotel.roomsError && (
        <div className="siteminder-hotel-notice">
          <p className="host-integrations-error">{texts.errors.SITEMINDER_UNAVAILABLE}</p>
          <button
            type="button"
            className="host-integrations-primary-btn"
            disabled={isBusy}
            onClick={onRetry}>
            {texts.retry}
          </button>
        </div>
      )}
      {!hotel.roomsError && !hasRooms && <p>{texts.noRooms}</p>}

      {hasRooms && (
        <ul className="siteminder-rooms">
          {hotel.rooms.map((room) => {
            const key = roomKey(hotel.hotelCode, room.roomTypeCode);
            return (
              <SiteMinderRoomRow
                key={key}
                room={room}
                texts={texts}
                propertyTitles={propertyTitles}
                freeProperties={freeProperties}
                outcome={outcome?.key === key ? outcome : null}
                isBusy={isBusy}
                isLinking={linkingKey === key}
                onLink={(domitsPropertyId) =>
                  onLink({
                    hotelCode: hotel.hotelCode,
                    roomTypeCode: room.roomTypeCode,
                    roomName: room.roomTypeName || room.roomTypeCode,
                    domitsPropertyId,
                  })
                }
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

HotelCard.propTypes = {
  hotel: PropTypes.shape({
    hotelCode: PropTypes.string.isRequired,
    rooms: PropTypes.array.isRequired,
    roomsError: PropTypes.string,
  }).isRequired,
  texts: PropTypes.object.isRequired,
  propertyTitles: PropTypes.instanceOf(Map).isRequired,
  freeProperties: PropTypes.array.isRequired,
  isBusy: PropTypes.bool.isRequired,
  linkingKey: PropTypes.string,
  outcome: PropTypes.shape({ key: PropTypes.string }),
  onLink: PropTypes.func.isRequired,
  onRetry: PropTypes.func.isRequired,
};

function ScreenNotices({ texts, isStale, isBusy, outcome, onRefresh }) {
  return (
    <>
      {outcome && <SiteMinderLinkOutcome outcome={outcome} texts={texts} showRoom />}
      {isStale && (
        <div className="siteminder-hotel-notice">
          <p className="host-integrations-error" role="alert">
            {texts.refreshFailed}
          </p>
          <button type="button" className="host-integrations-primary-btn" disabled={isBusy} onClick={onRefresh}>
            {texts.retry}
          </button>
        </div>
      )}
    </>
  );
}

ScreenNotices.propTypes = {
  texts: PropTypes.object.isRequired,
  isStale: PropTypes.bool.isRequired,
  isBusy: PropTypes.bool.isRequired,
  outcome: PropTypes.object,
  onRefresh: PropTypes.func.isRequired,
};

const hasRoom = (hotels, key) =>
  hotels.some(({ hotelCode, rooms }) => rooms.some(({ roomTypeCode }) => roomKey(hotelCode, roomTypeCode) === key));

function HotelList({ texts, screen }) {
  const { hotels, properties, isBusy, linkingKey, outcome, link, reload } = screen;

  if (hotels.length === 0) {
    return (
      <div className="host-integrations-card siteminder-hotel">
        <h2>{texts.noHotelsTitle}</h2>
        <p>{texts.noHotelsText}</p>
        <Link className="host-integrations-market-action" to={TALK_TO_SALES_PATH}>
          {texts.contact}
        </Link>
      </div>
    );
  }

  const propertyTitles = new Map(properties.map((property) => [property.id, property.title]));
  const linkedIds = new Set(hotels.flatMap((hotel) => hotel.rooms.flatMap((room) => room.domitsPropertyIds || [])));
  const freeProperties = properties.filter((property) => !linkedIds.has(property.id));

  return hotels.map((hotel) => (
    <HotelCard
      key={hotel.hotelCode}
      hotel={hotel}
      texts={texts}
      propertyTitles={propertyTitles}
      freeProperties={freeProperties}
      isBusy={isBusy}
      linkingKey={linkingKey}
      outcome={outcome}
      onLink={link}
      onRetry={reload}
    />
  ));
}

const screenShape = PropTypes.shape({
  loadState: PropTypes.string.isRequired,
  hotels: PropTypes.array.isRequired,
  properties: PropTypes.array.isRequired,
  isStale: PropTypes.bool.isRequired,
  isBusy: PropTypes.bool.isRequired,
  linkingKey: PropTypes.string,
  outcome: PropTypes.object,
  link: PropTypes.func.isRequired,
  refresh: PropTypes.func.isRequired,
  reload: PropTypes.func.isRequired,
});

HotelList.propTypes = {
  texts: PropTypes.object.isRequired,
  screen: screenShape.isRequired,
};

function SiteMinderContent({ texts, screen }) {
  const { loadState, hotels, isStale, isBusy, outcome, refresh, reload } = screen;

  if (loadState === LOAD_STATE.LOADING) return <p role="status">{texts.loading}</p>;

  if (loadState === LOAD_STATE.ERROR) {
    return (
      <div className="host-integrations-card siteminder-hotel">
        <p className="host-integrations-error" role="alert">
          {texts.loadError}
        </p>
        <button type="button" className="host-integrations-primary-btn" onClick={reload}>
          {texts.retry}
        </button>
      </div>
    );
  }

  const outcomeWithoutRoom = outcome && !hasRoom(hotels, outcome.key) ? outcome : null;

  return (
    <>
      <ScreenNotices
        texts={texts}
        isStale={isStale}
        isBusy={isBusy}
        outcome={outcomeWithoutRoom}
        onRefresh={refresh}
      />
      <HotelList texts={texts} screen={screen} />
    </>
  );
}

SiteMinderContent.propTypes = {
  texts: PropTypes.object.isRequired,
  screen: screenShape.isRequired,
};

export default function SiteMinderConnectPage() {
  const { language } = useContext(LanguageContext);
  const texts = resolveIntegrationContent(language).siteMinder;
  const enabled = isSiteMinderEnabled();
  const screen = useSiteMinderConnect({ enabled });

  if (!enabled) return <Navigate to={INTEGRATIONS_PATH} replace />;

  return (
    <main className="host-integrations-page">
      <header className="host-integrations-hero">
        <div>
          <Link to={INTEGRATIONS_PATH}>{texts.back}</Link>
          <h1>SiteMinder</h1>
          <p className="host-integrations-subtitle">{texts.subtitle}</p>
        </div>
      </header>

      <SiteMinderContent texts={texts} screen={screen} />
    </main>
  );
}
