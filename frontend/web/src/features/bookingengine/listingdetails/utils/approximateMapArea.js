export const APPROXIMATE_AREA_DIAMETER_METERS = 1600;

const COORDINATE_MAP_ZOOM = 13;
const CITY_MAP_ZOOM = 14;
const METERS_PER_PIXEL_AT_ZOOM_ZERO = 156543.03392;
const MAX_CIRCLE_DIAMETER_PIXELS = 300;
const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

const isCoordinate = (value, limit) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit;

export const hasValidCoordinates = (location) =>
  isCoordinate(location?.latitude, MAX_LATITUDE) && isCoordinate(location?.longitude, MAX_LONGITUDE);

export const buildCityMapUrl = (location) => {
  const query = [location?.city, location?.country].filter(Boolean).join(", ");
  return `https://maps.google.com/maps?q=${encodeURIComponent(query)}&z=${CITY_MAP_ZOOM}&output=embed`;
};

export const buildCoordinateMapUrl = ({ latitude, longitude }) =>
  `https://maps.google.com/maps?ll=${latitude},${longitude}&z=${COORDINATE_MAP_ZOOM}&output=embed`;

export const getApproximateCircleDiameterPixels = (latitude) => {
  const metersPerPixel = (METERS_PER_PIXEL_AT_ZOOM_ZERO * Math.cos((latitude * Math.PI) / 180)) / 2 ** COORDINATE_MAP_ZOOM;
  return Math.min(Math.round(APPROXIMATE_AREA_DIAMETER_METERS / metersPerPixel), MAX_CIRCLE_DIAMETER_PIXELS);
};

export const getGuestMap = (location) =>
  hasValidCoordinates(location)
    ? {
        url: buildCoordinateMapUrl(location),
        circleDiameterPixels: getApproximateCircleDiameterPixels(location.latitude),
      }
    : { url: buildCityMapUrl(location), circleDiameterPixels: null };
