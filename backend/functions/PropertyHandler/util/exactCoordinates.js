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

// The stored point, every digit. Only the route of the owner and co-host may use this. Everything else
// goes through toApproximateCoordinates, which rounds. A value that is not on the globe gives null,
// so the editor shows its note instead of a pin in the wrong place.
export const toExactCoordinates = (latitude, longitude) => {
  const exactLatitude = toFiniteNumber(latitude);
  const exactLongitude = toFiniteNumber(longitude);
  const isOnTheGlobe =
    exactLatitude !== null &&
    exactLongitude !== null &&
    Math.abs(exactLatitude) <= MAX_LATITUDE &&
    Math.abs(exactLongitude) <= MAX_LONGITUDE;
  // Adding 0 turns -0 into 0.
  return isOnTheGlobe ? { latitude: exactLatitude + 0, longitude: exactLongitude + 0 } : { ...NO_COORDINATES };
};
