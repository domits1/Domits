import { toValidCoordinates } from "./coordinateRange.js";

export const PUBLIC_COORDINATE_DECIMALS = 2;

const NO_COORDINATES = Object.freeze({ latitude: null, longitude: null });

const roundCoordinate = (value) => {
  const factor = 10 ** PUBLIC_COORDINATE_DECIMALS;
  return Math.round(value * factor) / factor + 0;
};

export const toApproximateCoordinates = (latitude, longitude) => {
  // A value outside the globe is corrupt data. Rounding it would publish a point that is not on the map.
  const exact = toValidCoordinates(latitude, longitude);
  if (!exact) {
    return { ...NO_COORDINATES };
  }
  return { latitude: roundCoordinate(exact.latitude), longitude: roundCoordinate(exact.longitude) };
};
