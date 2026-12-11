export const PUBLIC_COORDINATE_DECIMALS = 2;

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
  if (exactLatitude === null || exactLongitude === null) {
    return { ...NO_COORDINATES };
  }
  return { latitude: roundCoordinate(exactLatitude), longitude: roundCoordinate(exactLongitude) };
};
