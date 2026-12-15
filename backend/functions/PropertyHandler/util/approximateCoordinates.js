export const PUBLIC_COORDINATE_DECIMALS = 2;

const MAX_LATITUDE = 90;
const MAX_LONGITUDE = 180;

const NO_COORDINATES = Object.freeze({ latitude: null, longitude: null });

const toFiniteNumber = (value) => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "string" && value.trim() === "") {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const roundCoordinate = (value) => {
  const factor = 10 ** PUBLIC_COORDINATE_DECIMALS;
  return Math.round(value * factor) / factor + 0;
};

export const toApproximateCoordinates = (latitude, longitude) => {
  const exactLatitude = toFiniteNumber(latitude);
  const exactLongitude = toFiniteNumber(longitude);
  // A value outside the globe is corrupt data. Rounding it would publish a point that is not on the map.
  const isOnTheGlobe =
    exactLatitude !== null &&
    exactLongitude !== null &&
    Math.abs(exactLatitude) <= MAX_LATITUDE &&
    Math.abs(exactLongitude) <= MAX_LONGITUDE;
  if (!isOnTheGlobe) {
    return { ...NO_COORDINATES };
  }
  return { latitude: roundCoordinate(exactLatitude), longitude: roundCoordinate(exactLongitude) };
};
